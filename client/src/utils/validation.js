// Client-side checks mirror the server rules for instant feedback (the server always re-validates).

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());

export function normalizeMobile(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

export const isMobile = (v) => /^[6-9]\d{9}$/.test(normalizeMobile(v));

export function passwordProblem(v) {
  if (!v || v.length < 8) return 'Password must be at least 8 characters';
  if (v.length > 72) return 'Password must be at most 72 characters';
  if (!/[A-Za-z]/.test(v)) return 'Password must contain at least one letter';
  if (!/\d/.test(v)) return 'Password must contain at least one number';
  return '';
}

/** rules: { field: (value, values) => errorMessage | '' } */
export function runChecks(rules, values) {
  const errors = {};
  for (const [field, check] of Object.entries(rules)) {
    const message = check(values[field], values);
    if (message) errors[field] = message;
  }
  return errors;
}

export const required = (label) => (v) => (String(v ?? '').trim() ? '' : `${label} is required`);

/** Checks an ID number against its type. Both are optional, so an empty number is fine. */
export function idNumberProblem(idType, number) {
  const text = String(number || '').replace(/[\s-]/g, '');
  if (!text) return '';
  if (idType === 'aadhaar' && !/^(\d{12}|\d{4})$/.test(text)) return 'Enter the 12-digit Aadhaar number, or only its last 4 digits';
  if (idType === 'pan' && !/^[A-Za-z]{5}\d{4}[A-Za-z]$/.test(text)) return 'Enter a valid PAN, for example ABCDE1234F';
  return '';
}
