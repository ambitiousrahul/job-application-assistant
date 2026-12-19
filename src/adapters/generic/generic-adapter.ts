import type { ATSAdapter, ApplicationState, FillValue, PageContext, PageType } from '../../core/adapter';
import { FieldRegistry } from '../../core/field-registry';
import { applyMarks, clearMarks } from '../../core/field-marker';
import { detectForms, type DetectionResult } from '../../core/form-detector';
import { fillField, fillFields } from '../../core/form-filler';
import { validateForm } from '../../core/validation-engine';
import type {
  FieldMark,
  FileAttachment,
  FillInstruction,
  FillResult,
  FormField,
  ValidationReport,
} from '../../core/types';

const CONFIRMATION = /thank you for (applying|your application)|application (has been )?(submitted|received|sent)|successfully (applied|submitted)/i;
const APPLY_CONTROL = /\bapply\b/i;
const MIN_APPLICATION_FIELDS = 3;

/** Works on any page by relying only on standard form semantics; platform adapters override what differs. */
export class GenericAdapter implements ATSAdapter {
  readonly id = 'generic' as const;
  readonly name = 'Generic form';
  private readonly registry = new FieldRegistry();
  private last: DetectionResult | null = null;

  constructor(private readonly context: PageContext) {}

  canHandle(): boolean {
    return true;
  }

  async scan(): Promise<DetectionResult> {
    this.last = detectForms(this.context.document, this.registry);
    return this.last;
  }

  async extractFields(): Promise<FormField[]> {
    return (await this.scan()).fields;
  }

  async detectPage(): Promise<PageType> {
    const { forms, fields } = this.last ?? (await this.scan());
    if (forms.some((f) => f.kind === 'application') && fields.length >= MIN_APPLICATION_FIELDS) return 'application-form';
    if (forms.some((f) => f.kind === 'login')) return 'login';
    const body = this.context.document.body?.innerText ?? '';
    if (CONFIRMATION.test(body)) return 'confirmation';
    const hasApply = Array.from(this.context.document.querySelectorAll('a, button, [role="button"]')).some((el) =>
      APPLY_CONTROL.test(el.textContent ?? ''),
    );
    if (fields.length > 0) return 'application-form';
    return hasApply ? 'job-listing' : 'unknown';
  }

  async fillField(field: FormField, value: FillValue): Promise<FillResult> {
    const ref = this.registry.get(field.id);
    if (!ref) return { fieldId: field.id, status: 'failed', verified: false, reason: 'Field is no longer on the page' };
    return fillField(ref, { ...value, fieldId: field.id });
  }

  fillAll(instructions: FillInstruction[]): Promise<FillResult[]> {
    return fillFields(this.registry, instructions);
  }

  async uploadResume(field: FormField, file: FileAttachment): Promise<FillResult> {
    return this.fillField(field, { kind: 'file', value: file.name, file });
  }

  async validate(): Promise<ValidationReport> {
    const { fields } = await this.scan();
    return validateForm(this.registry, fields);
  }

  async getApplicationState(): Promise<ApplicationState> {
    return { ats: this.id, pageType: await this.detectPage(), authenticated: null };
  }

  mark(marks: FieldMark[]): void {
    applyMarks(this.context.document, this.registry, marks);
  }

  clearMarks(): void {
    clearMarks(this.context.document);
  }
}
