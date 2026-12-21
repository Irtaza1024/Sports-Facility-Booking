export const pad = (n) => String(n).padStart(2, '0');
export const hourOf = (t) => parseInt(String(t).split(':')[0], 10);
export const hourLabel = (h) => `${pad(h)}:00`;
export const money = (n) => `${Number(n).toFixed(2)} units`;

/* Pure date arithmetic on "YYYY-MM-DD" strings (the server decides what "today" is) */
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function endLabel(start, duration) {
  return hourLabel(hourOf(start) + duration);
}

/* Only these class names can ever reach the DOM (never raw server text) */
export const STATUS_CLASS = {
  Pending: 'status-pending', Approved: 'status-approved', Rejected: 'status-rejected',
  Cancelled: 'status-cancelled', Completed: 'status-completed',
};
export const SLOT_CLASS = {
  Available: 'slot-available', Pending: 'slot-pending', Booked: 'slot-booked',
  Maintenance: 'slot-maintenance', Past: 'slot-past',
};
export const SLOT_SYMBOL = { Pending: '◔', Booked: '✖', Maintenance: '⚒', Past: '–' };
