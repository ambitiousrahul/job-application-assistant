import { adapterRegistry } from '../adapters/adapter-registry';
import type { ATSAdapter, PageContext } from '../core/adapter';
import { detectAts } from '../core/ats-detector';
import { observeForm, type FormObserver } from '../core/dynamic-observer';
import {
  success,
  type ContentRequest,
  type ContentResponseMap,
  type FormChangedEvent,
  type Result,
} from '../messaging/protocol';

function buildContext(win: Window): PageContext {
  const doc = win.document;
  const hostname = win.location.hostname;
  return {
    url: win.location.href,
    hostname,
    title: doc.title,
    isTopFrame: win.top === win,
    document: doc,
    ats: detectAts({ hostname }, doc),
  };
}

/** Lives in each frame: scans, fills and validates on request, and reports DOM changes. */
export class ContentController {
  private observer: FormObserver | null = null;

  constructor(
    private readonly win: Window,
    private readonly notify: (event: FormChangedEvent) => void,
  ) {}

  private adapterInstance: ATSAdapter | null = null;

  /** One adapter per page keeps field ids stable between scan and fill. */
  private current(): ATSAdapter {
    this.adapterInstance ??= adapterRegistry.resolve(buildContext(this.win));
    return this.adapterInstance;
  }

  async handle(request: ContentRequest): Promise<Result<ContentResponseMap[ContentRequest['type']]>> {
    return success(await this.run(request));
  }

  private async run(request: ContentRequest): Promise<ContentResponseMap[ContentRequest['type']]> {
    switch (request.type) {
      case 'PING':
        return { alive: true };
      case 'SCAN': {
        const adapter = this.current();
        const { forms, fields } = await adapter.scan();
        const context = buildContext(this.win);
        return {
          context: {
            url: context.url,
            hostname: context.hostname,
            title: context.title,
            isTopFrame: context.isTopFrame,
            ats: context.ats,
            pageType: await adapter.detectPage(),
          },
          forms,
          fields,
        };
      }
      case 'FILL': {
        this.observer?.pause();
        try {
          return await this.current().fillAll(request.instructions);
        } finally {
          this.observer?.resume();
        }
      }
      case 'VALIDATE':
        return this.current().validate();
      case 'MARK':
        this.current().mark(request.marks);
        return null;
      case 'CLEAR_MARKS':
        this.current().clearMarks();
        return null;
      case 'OBSERVE':
        this.observer?.disconnect();
        this.observer = request.enabled
          ? observeForm(this.win.document, () => this.notify({ scope: 'event', type: 'FORM_CHANGED' }))
          : null;
        return null;
    }
  }
}
