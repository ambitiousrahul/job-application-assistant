export type FieldType =
  | 'text'
  | 'email'
  | 'tel'
  | 'number'
  | 'url'
  | 'date'
  | 'textarea'
  | 'select'
  | 'combobox'
  | 'radio'
  | 'checkbox'
  | 'file'
  | 'unknown';

export interface FieldOption {
  value: string;
  label: string;
}

/** Normalized, serializable description of one form control (or one radio group). */
export interface FormField {
  /** Stable for the lifetime of the page; prefixed with the frame id once it leaves the content script. */
  id: string;
  type: FieldType;
  label: string;
  /** `name` attribute, falling back to the element id. */
  name: string;
  placeholder: string;
  description: string;
  sectionHeading: string;
  formId: string;
  required: boolean;
  options: FieldOption[];
  /** Current value. Checkbox: 'true' | 'false'. File: attached file names. Radio: selected option value. */
  value: string;
  autocomplete: string;
  maxLength: number | null;
  min: string | null;
  max: string | null;
  step: string | null;
  pattern: string | null;
  disabled: boolean;
  readOnly: boolean;
}

export type FormKind = 'application' | 'login' | 'other';

export interface DetectedForm {
  id: string;
  title: string;
  kind: FormKind;
  fieldIds: string[];
}

export type FillKind = 'text' | 'choice' | 'boolean' | 'file';

export interface FileAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface FillInstruction {
  fieldId: string;
  kind: FillKind;
  value: string | boolean;
  /** Human readable label of the value; used to match custom dropdown options. */
  label?: string;
  file?: FileAttachment;
}

export type FillStatus = 'filled' | 'failed' | 'skipped';

export interface FillResult {
  fieldId: string;
  status: FillStatus;
  /** True when the value was read back after framework updates and still matched. */
  verified: boolean;
  reason?: string;
  finalValue?: string;
}

export type IssueSeverity = 'error' | 'warning';

export type IssueCode =
  | 'required-empty'
  | 'invalid-email'
  | 'invalid-phone'
  | 'invalid-number'
  | 'invalid-url'
  | 'out-of-range'
  | 'option-mismatch'
  | 'too-long'
  | 'pattern-mismatch'
  | 'file-missing'
  | 'page-error'
  | 'consent-unhandled';

export interface ValidationIssue {
  fieldId: string;
  severity: IssueSeverity;
  code: IssueCode;
  message: string;
}

export interface ValidationReport {
  issues: ValidationIssue[];
  /** False when any blocking error remains; a later submission step must not proceed. */
  canProceed: boolean;
}

export type MarkStatus = 'filled' | 'review' | 'missing' | 'error';

export interface FieldMark {
  fieldId: string;
  status: MarkStatus;
}

export interface PageContextInfo {
  url: string;
  hostname: string;
  title: string;
  isTopFrame: boolean;
}
