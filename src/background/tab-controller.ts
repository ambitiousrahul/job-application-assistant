import {
  CONTENT_SCRIPT_FILE,
  failure,
  globalId,
  splitGlobalId,
  success,
  type ContentRequest,
  type ContentResponseMap,
  type FrameScan,
  type Result,
  type TabRequest,
  type TabResponseMap,
  type TabScan,
} from '../messaging/protocol';
import type { FieldMark, FillInstruction, FillResult, ValidationReport } from '../core/types';

const NO_ACCESS = /cannot access|permission|extension manifest must request|not allowed|chrome:\/\/|chrome-extension:\/\//i;
const NO_TAB = /no tab with id|tab was closed|invalid tab/i;

function describe(error: unknown): { code: 'NO_ACCESS' | 'NO_TAB' | 'UNKNOWN'; message: string } {
  const message = error instanceof Error ? error.message : String(error);
  if (NO_TAB.test(message)) return { code: 'NO_TAB', message: 'The tab is no longer available.' };
  if (NO_ACCESS.test(message)) {
    return {
      code: 'NO_ACCESS',
      message: 'No access to this page yet. Click the extension icon on the tab, or allow access in Settings.',
    };
  }
  return { code: 'UNKNOWN', message };
}

/** Injects the content script into every accessible frame; running it again is harmless. */
async function injectFrames(tabId: number): Promise<number[]> {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    files: [CONTENT_SCRIPT_FILE],
  });
  return [...new Set(results.map((r) => r.frameId))];
}

async function sendToFrame<T extends ContentRequest['type']>(
  tabId: number,
  frameId: number,
  request: Extract<ContentRequest, { type: T }>,
): Promise<ContentResponseMap[T]> {
  const response = (await chrome.tabs.sendMessage(tabId, request, { frameId })) as Result<ContentResponseMap[T]> | undefined;
  if (!response) throw new Error('No response from the page. Reload it and try again.');
  if (!response.ok) throw new Error(response.error.message);
  return response.data;
}

async function scanTab(tabId: number): Promise<TabScan> {
  const frameIds = await injectFrames(tabId);
  const scans = (
    await Promise.all(
      frameIds.map(async (frameId) => {
        try {
          return { frameId, scan: (await sendToFrame(tabId, frameId, { scope: 'content', type: 'SCAN' })) as FrameScan };
        } catch {
          return null;
        }
      }),
    )
  ).filter((s): s is { frameId: number; scan: FrameScan } => s !== null);

  const top = scans.find((s) => s.frameId === 0);
  if (!top) throw new Error('Cannot access the page');

  const withForms = scans.find((s) => s.scan.context.pageType === 'application-form');
  const specificAts = scans.find((s) => s.scan.context.ats !== 'generic');

  return {
    tabId,
    url: top.scan.context.url,
    title: top.scan.context.title,
    ats: (specificAts ?? top).scan.context.ats,
    pageType: (withForms ?? top).scan.context.pageType,
    forms: scans.flatMap(({ frameId, scan }) =>
      scan.forms.map((form) => ({
        ...form,
        id: globalId(frameId, form.id),
        fieldIds: form.fieldIds.map((id) => globalId(frameId, id)),
      })),
    ),
    fields: scans.flatMap(({ frameId, scan }) =>
      scan.fields.map((field) => ({ ...field, id: globalId(frameId, field.id), formId: globalId(frameId, field.formId) })),
    ),
    frameCount: scans.length,
  };
}

function groupByFrame<T>(items: T[], idOf: (item: T) => string): Map<number, Array<{ item: T; localId: string }>> {
  const groups = new Map<number, Array<{ item: T; localId: string }>>();
  for (const item of items) {
    const parts = splitGlobalId(idOf(item));
    if (!parts) continue;
    const list = groups.get(parts.frameId) ?? [];
    list.push({ item, localId: parts.localId });
    groups.set(parts.frameId, list);
  }
  return groups;
}

async function fillTab(tabId: number, instructions: FillInstruction[]): Promise<FillResult[]> {
  const groups = groupByFrame(instructions, (i) => i.fieldId);
  const byGlobalId = new Map<string, FillResult>();
  await Promise.all(
    [...groups].map(async ([frameId, entries]) => {
      const results = await sendToFrame(tabId, frameId, {
        scope: 'content',
        type: 'FILL',
        instructions: entries.map(({ item, localId }) => ({ ...item, fieldId: localId })),
      });
      results.forEach((r) => byGlobalId.set(globalId(frameId, r.fieldId), { ...r, fieldId: globalId(frameId, r.fieldId) }));
    }),
  );
  return instructions.map(
    (i) => byGlobalId.get(i.fieldId) ?? { fieldId: i.fieldId, status: 'failed', verified: false, reason: 'Frame is unavailable' },
  );
}

async function validateTab(tabId: number): Promise<ValidationReport> {
  const frameIds = await injectFrames(tabId);
  const reports = await Promise.all(
    frameIds.map(async (frameId) => {
      try {
        return { frameId, report: await sendToFrame(tabId, frameId, { scope: 'content', type: 'VALIDATE' }) };
      } catch {
        return null;
      }
    }),
  );
  const issues = reports.flatMap((r) =>
    r ? r.report.issues.map((issue) => ({ ...issue, fieldId: globalId(r.frameId, issue.fieldId) })) : [],
  );
  return { issues, canProceed: reports.every((r) => !r || r.report.canProceed) };
}

async function markTab(tabId: number, marks: FieldMark[]): Promise<null> {
  const groups = groupByFrame(marks, (m) => m.fieldId);
  await Promise.all(
    [...groups].map(([frameId, entries]) =>
      sendToFrame(tabId, frameId, {
        scope: 'content',
        type: 'MARK',
        marks: entries.map(({ item, localId }) => ({ ...item, fieldId: localId })),
      }),
    ),
  );
  return null;
}

async function broadcast(tabId: number, request: Extract<ContentRequest, { type: 'CLEAR_MARKS' | 'OBSERVE' }>): Promise<null> {
  const frameIds = await injectFrames(tabId);
  await Promise.all(frameIds.map((frameId) => sendToFrame(tabId, frameId, request).catch(() => null)));
  return null;
}

export async function handleTabRequest(request: TabRequest): Promise<Result<TabResponseMap[TabRequest['type']]>> {
  try {
    switch (request.type) {
      case 'SCAN':
        return success(await scanTab(request.tabId));
      case 'FILL':
        return success(await fillTab(request.tabId, request.instructions));
      case 'VALIDATE':
        return success(await validateTab(request.tabId));
      case 'MARK':
        return success(await markTab(request.tabId, request.marks));
      case 'CLEAR_MARKS':
        return success(await broadcast(request.tabId, { scope: 'content', type: 'CLEAR_MARKS' }));
      case 'OBSERVE':
        return success(await broadcast(request.tabId, { scope: 'content', type: 'OBSERVE', enabled: request.enabled }));
    }
  } catch (error) {
    const { code, message } = describe(error);
    return failure(code, message);
  }
}
