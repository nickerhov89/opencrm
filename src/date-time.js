// PostgreSQL text timestamps without an offset are UTC, just like ISO timestamps with Z.
// Date-only custom fields are calendar dates and must never shift to the previous day.
let timeZone = 'Europe/Moscow';
let inputFormatter;
export function setAccountTimeZone(value) {
  try { new Intl.DateTimeFormat('ru-RU', {timeZone: value}).format(); timeZone = value; } catch { timeZone = 'Europe/Moscow'; }
  inputFormatter=undefined;
}
export function parseTimestamp(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  let text = String(value).trim().replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T00:00:00Z';
  else if (/[+-]\d{2}$/.test(text)) text+=':00';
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

export const getAccountTimeZone=()=>timeZone;
export function accountDateTimeInput(value){
 const date=parseTimestamp(value);if(!date)return '';
 inputFormatter??=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const parts=Object.fromEntries(inputFormatter.formatToParts(date).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function fromAccountDateTime(value){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))throw Error('Проверьте дату и время');
 const naive=Date.parse(value+'Z');if(!Number.isFinite(naive)||new Date(naive).toISOString().slice(0,16)!==value)throw Error('Проверьте дату и время');
 const offsets=new Set([-864e5,0,864e5].map(delta=>{const instant=new Date(naive+delta);return Date.parse(accountDateTimeInput(instant)+'Z')-instant.getTime()}));
 const candidates=[...offsets].map(offset=>new Date(naive-offset)).filter(date=>accountDateTimeInput(date)===value);
 if(candidates.length!==1)throw Error(candidates.length?'Время неоднозначно при переводе часов. Выберите другое время.':'Такого времени нет при переводе часов. Выберите другое время.');
 return candidates[0];
}
// A date used only for calendar coordinates, never persisted as an instant.
export const accountCalendarDate=value=>{const input=accountDateTimeInput(value);return input?new Date(input):null};
