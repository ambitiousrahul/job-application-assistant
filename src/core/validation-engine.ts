import { textFromIdRefs } from './dom-utils';
import type { FieldRegistry } from './field-registry';
import type { FormField, IssueCode, ValidationIssue, ValidationReport } from './types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_CHARS = /^\+?[\d\s().\-]+$/;

const issue = (field: FormField, code: IssueCode, message: string, severity: ValidationIssue['severity'] = 'error'): ValidationIssue => ({
  fieldId: field.id,
  code,
  message: `${field.label || field.name || 'Field'}: ${message}`,
  severity,
});

function isEmpty(field: FormField): boolean {
  if (field.type === 'checkbox') return field.value !== 'true';
  return field.value.trim() === '';
}

function optionKnown(field: FormField): boolean {
  const wanted = field.value.trim().toLowerCase();
  return field.options.some((o) => o.value.toLowerCase() === wanted || o.label.trim().toLowerCase() === wanted);
}

function safeRegExp(pattern: string): RegExp | null {
  try {
    return new RegExp(`^(?:${pattern})$`, 'u');
  } catch {
    return null;
  }
}

function validateField(field: FormField): ValidationIssue[] {
  if (field.disabled) return [];
  const issues: ValidationIssue[] = [];

  if (isEmpty(field)) {
    if (field.required) {
      if (field.type === 'file') issues.push(issue(field, 'file-missing', 'a file is required'));
      else if (field.type === 'checkbox') issues.push(issue(field, 'consent-unhandled', 'must be ticked by you'));
      else issues.push(issue(field, 'required-empty', 'required and still empty'));
    }
    return issues;
  }

  const value = field.value.trim();
  switch (field.type) {
    case 'email':
      if (!EMAIL.test(value)) issues.push(issue(field, 'invalid-email', 'not a valid email address'));
      break;
    case 'tel': {
      const digits = value.replace(/\D/g, '');
      if (!PHONE_CHARS.test(value) || digits.length < 7 || digits.length > 15) {
        issues.push(issue(field, 'invalid-phone', 'not a valid phone number'));
      }
      break;
    }
    case 'number': {
      const n = Number(value);
      if (!Number.isFinite(n)) issues.push(issue(field, 'invalid-number', 'not a number'));
      else if ((field.min !== null && n < Number(field.min)) || (field.max !== null && n > Number(field.max))) {
        issues.push(issue(field, 'out-of-range', `must be between ${field.min ?? '−∞'} and ${field.max ?? '∞'}`));
      }
      break;
    }
    case 'url':
      try {
        new URL(value);
      } catch {
        issues.push(issue(field, 'invalid-url', 'not a valid URL'));
      }
      break;
    case 'select':
    case 'radio':
      if (field.options.length > 0 && !optionKnown(field)) {
        issues.push(issue(field, 'option-mismatch', 'selected value is not an available option'));
      }
      break;
    default:
      break;
  }

  if (field.maxLength !== null && value.length > field.maxLength) {
    issues.push(issue(field, 'too-long', `exceeds ${field.maxLength} characters`));
  }
  if (field.pattern) {
    const re = safeRegExp(field.pattern);
    if (re && !re.test(value)) issues.push(issue(field, 'pattern-mismatch', 'does not match the required format'));
  }
  return issues;
}

/** Rule-based checks on a fresh scan of the form. */
export function validateFields(fields: FormField[]): ValidationIssue[] {
  return fields.flatMap(validateField);
}

/** Errors the page itself reports: aria-invalid with its message, or failing native constraint validation. */
export function pageIssues(registry: FieldRegistry, fields: FormField[]): ValidationIssue[] {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const issues: ValidationIssue[] = [];
  for (const ref of registry.all()) {
    const field = byId.get(ref.id);
    if (!field || field.disabled) continue;
    const el = ref.element as HTMLInputElement;
    const explicit = el.getAttribute('aria-invalid') === 'true';
    const native = typeof el.checkValidity === 'function' && !el.checkValidity() && !isEmpty(field);
    if (!explicit && !native) continue;
    const message =
      textFromIdRefs(el, 'aria-errormessage') || textFromIdRefs(el, 'aria-describedby') || el.validationMessage || 'the page reports an error';
    issues.push(issue(field, 'page-error', message));
  }
  return issues;
}

export function buildReport(issues: ValidationIssue[]): ValidationReport {
  const seen = new Set<string>();
  const unique = issues.filter((i) => {
    // A page-reported error on a field we already flagged adds no information.
    const key = i.code === 'page-error' ? `${i.fieldId}:any` : `${i.fieldId}:${i.code}`;
    if (i.code === 'page-error' && issues.some((o) => o.fieldId === i.fieldId && o.code !== 'page-error')) return false;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { issues: unique, canProceed: !unique.some((i) => i.severity === 'error') };
}

export function validateForm(registry: FieldRegistry, fields: FormField[]): ValidationReport {
  return buildReport([...validateFields(fields), ...pageIssues(registry, fields)]);
}
