import type { AtsId } from '../core/ats-detector';
import type { PageType } from '../core/adapter';
import type {
  DetectedForm,
  FieldMark,
  FillInstruction,
  FillResult,
  FormField,
  PageContextInfo,
  ValidationReport,
} from '../core/types';

export const CONTENT_SCRIPT_FILE = 'injected.js';

export type ErrorCode = 'NO_ACCESS' | 'NO_TAB' | 'UNREACHABLE' | 'UNKNOWN';

export interface MessageError {
  code: ErrorCode;
  message: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: MessageError };

export const success = <T>(data: T): Result<T> => ({ ok: true, data });
export const failure = (code: ErrorCode, message: string): Result<never> => ({ ok: false, error: { code, message } });

/* Background → content script (one frame). Field ids are frame-local. */

export type ContentRequest =
  | { scope: 'content'; type: 'PING' }
  | { scope: 'content'; type: 'SCAN' }
  | { scope: 'content'; type: 'FILL'; instructions: FillInstruction[] }
  | { scope: 'content'; type: 'VALIDATE' }
  | { scope: 'content'; type: 'MARK'; marks: FieldMark[] }
  | { scope: 'content'; type: 'CLEAR_MARKS' }
  | { scope: 'content'; type: 'OBSERVE'; enabled: boolean };

export interface FrameScan {
  context: PageContextInfo & { ats: AtsId; pageType: PageType };
  forms: DetectedForm[];
  fields: FormField[];
}

export interface ContentResponseMap {
  PING: { alive: true };
  SCAN: FrameScan;
  FILL: FillResult[];
  VALIDATE: ValidationReport;
  MARK: null;
  CLEAR_MARKS: null;
  OBSERVE: null;
}

/* Side panel → background. Field ids are `${frameId}:${localId}`. */

export type TabRequest =
  | { scope: 'tab'; type: 'SCAN'; tabId: number }
  | { scope: 'tab'; type: 'FILL'; tabId: number; instructions: FillInstruction[] }
  | { scope: 'tab'; type: 'VALIDATE'; tabId: number }
  | { scope: 'tab'; type: 'MARK'; tabId: number; marks: FieldMark[] }
  | { scope: 'tab'; type: 'CLEAR_MARKS'; tabId: number }
  | { scope: 'tab'; type: 'OBSERVE'; tabId: number; enabled: boolean };

export interface TabScan {
  tabId: number;
  url: string;
  title: string;
  ats: AtsId;
  pageType: PageType;
  forms: DetectedForm[];
  fields: FormField[];
  frameCount: number;
}

export interface TabResponseMap {
  SCAN: TabScan;
  FILL: FillResult[];
  VALIDATE: ValidationReport;
  MARK: null;
  CLEAR_MARKS: null;
  OBSERVE: null;
}

/** Content script → everyone listening; the receiver learns the tab from `sender.tab.id`. */
export interface FormChangedEvent {
  scope: 'event';
  type: 'FORM_CHANGED';
}

export const FRAME_SEPARATOR = ':';
export const globalId = (frameId: number, localId: string) => `${frameId}${FRAME_SEPARATOR}${localId}`;

export function splitGlobalId(id: string): { frameId: number; localId: string } | null {
  const at = id.indexOf(FRAME_SEPARATOR);
  if (at <= 0) return null;
  const frameId = Number(id.slice(0, at));
  return Number.isInteger(frameId) ? { frameId, localId: id.slice(at + 1) } : null;
}
