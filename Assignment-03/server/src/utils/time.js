/* Date and time helpers. Dates are "YYYY-MM-DD" strings and start times are "HH:00" strings (as in Assignment 2).
   "Today" and "past" are decided in the configured time zone (APP_TZ), never in the browser. */
import { APP_TZ, OPEN_HOUR, CLOSE_HOUR } from '../config.js';
import { now } from './clock.js';

const pad = (n) => String(n).padStart(2, '0');

const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function partsAt(ms) {
  const o = {};
  for (const p of fmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}

/* Offset (ms) of the time zone from UTC at a given instant */
function offsetAt(ms) {
  const p = partsAt(ms);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

export function todayString() {
  const p = partsAt(now());
  return `${p.year}-${p.month}-${p.day}`;
}

export function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function validDate(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, day));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === day;
}

/* Epoch milliseconds of "date hour:00" in the configured time zone (hour may be 24 or more) */
export function slotTimestamp(date, hour) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, 0, 0);
  let ts = guess - offsetAt(guess);
  ts = guess - offsetAt(ts);                 // second pass handles daylight-saving edges
  return ts;
}

export const isPast = (date, hour) => slotTimestamp(date, hour) <= now();
export const hourOf = (t) => parseInt(String(t).split(':')[0], 10);
export const hourLabel = (h) => `${pad(h)}:00`;
export const validStartTime = (t) => /^\d{2}:00$/.test(t) && hourOf(t) >= OPEN_HOUR && hourOf(t) <= CLOSE_HOUR - 1;
export const validEndTime = (t) => /^\d{2}:00$/.test(t) && hourOf(t) >= OPEN_HOUR + 1 && hourOf(t) <= CLOSE_HOUR;
