// Typed dates in the app: people type 01042024 and see 01/04/2024; the server gets 2024-04-01.

/** Adds the slashes while typing (digits only, DD/MM/YYYY). */
export function formatDayInput(text) {
  const d = String(text || '').replace(/\D/g, '').slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join('/');
}

/** DD/MM/YYYY -> YYYY-MM-DD, or null when it is not a real calendar day. */
export function dayInputToKey(text) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || ''));
  if (!match) return null;
  const key = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${key}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === key ? key : null;
}

export const keyToDayInput = (key) => (key ? key.split('-').reverse().join('/') : '');

/** Message for a joining date, or '' when it can be saved. today is a YYYY-MM-DD key. */
export function joiningDateProblem(text, today) {
  const key = dayInputToKey(text);
  if (!key) return 'Enter the date as DD/MM/YYYY';
  if (key > today) return 'Joining date cannot be in the future';
  if (key < '2000-01-01') return 'Joining date cannot be before the year 2000';
  return '';
}
