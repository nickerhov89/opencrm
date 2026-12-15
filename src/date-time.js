// PostgreSQL text timestamps without an offset are UTC, just like ISO timestamps with Z.
// Date-only custom fields are calendar dates and must never shift to the previous day.
let timeZone = 'Europe/Moscow';
export function setAccountTimeZone(value) {
  try { new Intl.DateTimeFormat('ru-RU', {timeZone: value}).format(); timeZone = value; } catch { timeZone = 'Europe/Moscow'; }
}
export function parseTimestamp(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  let text = String(value).trim().replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T00:00:00Z';
  else if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) text += 'Z';
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}
export function formatTimestamp(value, options = {}) {
  const date = parseTimestamp(value);
  return date ? date.toLocaleString('ru-RU', {timeZone:/^\d{4}-\d{2}-\d{2}$/.test(String(value))?'UTC':timeZone, ...options}) : '—';
}
export const formatDate = value => formatTimestamp(value, {day:'2-digit', month:'2-digit', year:'numeric'});
export const formatDateTime = value => formatTimestamp(value, {day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'});
