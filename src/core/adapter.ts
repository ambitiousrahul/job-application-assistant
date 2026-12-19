import type { AtsId } from './ats-detector';
import type { DetectionResult } from './form-detector';
import type {
  FieldMark,
  FileAttachment,
  FillInstruction,
  FillResult,
  FormField,
  PageContextInfo,
  ValidationReport,
} from './types';

export type PageType = 'job-listing' | 'application-form' | 'login' | 'confirmation' | 'unknown';

export interface PageContext extends PageContextInfo {
  document: Document;
  ats: AtsId;
}

export interface ApplicationStep {
  index: number;
  total: number;
  label: string;
}

/** Snapshot of where the candidate is in an application; multi-step adapters (Workday, SAP) will extend it. */
export interface ApplicationState {
  ats: AtsId;
  pageType: PageType;
  /** `null` when the platform's sign-in state cannot be determined. */
  authenticated: boolean | null;
  step?: ApplicationStep;
}

export interface NavigationResult {
  moved: boolean;
  reason?: string;
}

export type FillValue = Omit<FillInstruction, 'fieldId'>;

/**
 * Contract every platform implementation follows. The first block mirrors the product plan; the
 * second block is the batch API the content script uses.
 */
export interface ATSAdapter {
  readonly id: AtsId;
  readonly name: string;

  canHandle(context: PageContext): boolean;
  detectPage(): Promise<PageType>;
  extractFields(): Promise<FormField[]>;
  fillField(field: FormField, value: FillValue): Promise<FillResult>;
  getApplicationState(): Promise<ApplicationState>;
  navigateToNextStep?(): Promise<NavigationResult>;
  uploadResume?(field: FormField, file: FileAttachment): Promise<FillResult>;

  scan(): Promise<DetectionResult>;
  fillAll(instructions: FillInstruction[]): Promise<FillResult[]>;
  validate(): Promise<ValidationReport>;
  mark(marks: FieldMark[]): void;
  clearMarks(): void;
}
