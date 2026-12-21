/* Availability, conflict and day-slot logic (ported from api/lib.php). */
import Booking from '../models/Booking.js';
import MaintenanceBlock from '../models/MaintenanceBlock.js';
import { OPEN_HOUR, CLOSE_HOUR, MAX_DAYS_AHEAD } from '../config.js';
import { addDays, todayString, hourOf, hourLabel, isPast } from '../utils/time.js';

/* Approved bookings that ended become Completed; Pending ones that were never reviewed become Rejected. */
export async function completePastBookings() {
  const rows = await Booking.find({ active: true, date: { $lte: todayString() } })
    .select('date start duration status').lean();
  const done = [];
  const expired = [];
  for (const r of rows) {
    if (!isPast(r.date, hourOf(r.start) + r.duration)) continue;
    (r.status === 'Approved' ? done : expired).push(r._id);
  }
  if (done.length) {
    await Booking.updateMany({ _id: { $in: done }, status: 'Approved' }, { $set: { status: 'Completed', active: false } });
  }
  if (expired.length) {
    await Booking.updateMany({ _id: { $in: expired }, status: 'Pending' },
      { $set: { status: 'Rejected', active: false, reason: 'Expired: not reviewed before the start time.' } });
  }
}

/* Active bookings and maintenance blocks of one facility between two dates */
export async function loadRange(facilityId, from, to) {
  const [bookings, blocks] = await Promise.all([
    Booking.find({ facility: facilityId, date: { $gte: from, $lte: to }, active: true })
      .select('date start duration status').lean(),
    MaintenanceBlock.find({ facility: facilityId, date: { $gte: from, $lte: to } }).lean(),
  ]);
  return { bookings, blocks };
}

export function findConflictIn(bookings, blocks, date, startH, duration, ignoreId = null) {
  const endH = startH + duration;
  for (const b of bookings) {
    if (b.date !== date || (ignoreId && String(b._id) === String(ignoreId))) continue;
    const s = hourOf(b.start);
    const e = s + b.duration;
    if (startH < e && s < endH) return { kind: 'booking', from: s, to: e, status: b.status };
  }
  for (const bl of blocks) {
    if (bl.date !== date) continue;
    const s = hourOf(bl.start);
    const e = hourOf(bl.end);
    if (startH < e && s < endH) return { kind: 'maintenance', from: s, to: e, reason: bl.reason };
  }
  return null;
}

export async function findConflict(facilityId, date, startH, duration, ignoreId = null) {
  const { bookings, blocks } = await loadRange(facilityId, date, date);
  return findConflictIn(bookings, blocks, date, startH, duration, ignoreId);
}

export function conflictMessage(c) {
  if (c.kind === 'maintenance') {
    return `That time overlaps a maintenance block (${hourLabel(c.from)} to ${hourLabel(c.to)}, ${c.reason}).`;
  }
  return `That time overlaps ${c.status === 'Approved' ? 'an' : 'a'} ${c.status} booking (${hourLabel(c.from)} to ${hourLabel(c.to)}).`;
}

/* One day of hourly slots: Maintenance / Booked / Pending / Past / Available */
export function daySlots(bookings, blocks, date) {
  const slots = [];
  for (let h = OPEN_HOUR; h < CLOSE_HOUR; h++) {
    let status = 'Available';
    const block = blocks.find((bl) => bl.date === date && h >= hourOf(bl.start) && h < hourOf(bl.end));
    if (block) {
      status = 'Maintenance';
    } else {
      const b = bookings.find((x) => x.date === date && h >= hourOf(x.start) && h < hourOf(x.start) + x.duration);
      if (b) status = b.status === 'Approved' ? 'Booked' : 'Pending';
      else if (isPast(date, h)) status = 'Past';
    }
    slots.push({ hour: h, label: `${hourLabel(h)} to ${hourLabel(h + 1)}`, status });
  }
  return slots;
}

/* First free slot after the requested one (same day later, or any later day within the booking window) */
export async function findNextSlot(facilityId, date, startH, duration, ignoreId = null) {
  const limit = addDays(todayString(), MAX_DAYS_AHEAD);
  const { bookings, blocks } = await loadRange(facilityId, date, limit);
  for (let day = 0; day <= MAX_DAYS_AHEAD; day++) {
    const d = addDays(date, day);
    if (d > limit) break;
    const first = day === 0 ? startH + 1 : OPEN_HOUR;
    for (let h = first; h + duration <= CLOSE_HOUR; h++) {
      if (!isPast(d, h) && !findConflictIn(bookings, blocks, d, h, duration, ignoreId)) {
        return { date: d, start: hourLabel(h) };
      }
    }
  }
  return null;
}
