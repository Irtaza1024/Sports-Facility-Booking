import { Router } from 'express';
import Facility from '../models/Facility.js';
import Booking from '../models/Booking.js';
import MaintenanceBlock from '../models/MaintenanceBlock.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { bodyObject } from '../middleware/common.js';
import { OPEN_HOUR, CLOSE_HOUR, MAX_DAYS_AHEAD } from '../config.js';
import { todayString, addDays, validDate, validStartTime, validEndTime, hourOf, hourLabel, isPast } from '../utils/time.js';
import { str, isObjectId } from '../utils/validate.js';
import { invalid, notFound, conflict } from '../utils/errors.js';

const router = Router();
router.use(authenticate, requireRole('Manager'));      // every maintenance route is Manager-only (401 guest, 403 member)

/* GET /api/maintenance -> { blocks } */
router.get('/', async (_req, res) => {
  const blocks = await MaintenanceBlock.find().sort({ date: 1, start: 1 });
  res.json({ blocks });
});

/* POST /api/maintenance { facilityId, date, start, end, reason, confirm? }
   If the block overlaps active bookings the server answers 409 with the list ("affected"). Repeat the request
   with "confirm": true to cancel those bookings (no fee) and add the block. */
router.post('/', async (req, res) => {
  const body = bodyObject(req);
  const b = { facilityId: str(body.facilityId), date: str(body.date), start: str(body.start), end: str(body.end), reason: str(body.reason) };
  const e = {};

  let facility = null;
  if (!b.facilityId) e.facilityId = 'Choose a facility.';
  else if (!isObjectId(b.facilityId) || !(facility = await Facility.findById(b.facilityId))) e.facilityId = 'That facility does not exist.';

  if (!b.date) e.date = 'This field is required.';
  else if (!validDate(b.date)) e.date = 'Enter a valid date.';
  else if (b.date < todayString()) e.date = 'The date cannot be in the past.';
  else if (b.date > addDays(todayString(), MAX_DAYS_AHEAD)) e.date = `Blocks can only be added for the next ${MAX_DAYS_AHEAD} days.`;

  if (!validStartTime(b.start)) e.start = `Choose a start time between ${hourLabel(OPEN_HOUR)} and ${hourLabel(CLOSE_HOUR - 1)}.`;
  if (!validEndTime(b.end)) e.end = `Choose an end time between ${hourLabel(OPEN_HOUR + 1)} and ${hourLabel(CLOSE_HOUR)}.`;
  if (!e.start && !e.end) {
    if (hourOf(b.end) <= hourOf(b.start)) e.end = 'The end time must be after the start time.';
    else if (!e.date && isPast(b.date, hourOf(b.end))) e.date = 'This block is in the past.';
  }
  if (!b.reason) e.reason = 'This field is required.';
  else if (b.reason.length > 80 || /[\x00-\x1F\x7F]/.test(b.reason)) e.reason = 'Use at most 80 characters, without control characters.';
  if (Object.keys(e).length) throw invalid(e);

  const s = hourOf(b.start);
  const en = hourOf(b.end);

  const sameDay = await MaintenanceBlock.find({ facility: facility._id, date: b.date });
  for (const bl of sameDay) {
    if (s < hourOf(bl.end) && hourOf(bl.start) < en) {
      throw invalid({ start: `This overlaps an existing maintenance block (${bl.start} to ${bl.end}).` });
    }
  }

  const active = await Booking.find({ facility: facility._id, date: b.date, active: true });
  const affected = active.filter((r) => s < hourOf(r.start) + r.duration && hourOf(r.start) < en);
  if (affected.length && body.confirm !== true) {
    throw conflict('This block overlaps existing bookings.', {}, {
      needsConfirmation: true,
      affected: affected.map((r) => ({
        id: String(r._id), memberName: r.memberName, status: r.status,
        description: `${facility.name}, ${r.date}, ${r.start} to ${hourLabel(hourOf(r.start) + r.duration)}`,
      })),
    });
  }

  if (affected.length) {
    await Booking.updateMany({ _id: { $in: affected.map((r) => r._id) } },
      { $set: { status: 'Cancelled', active: false, fee: 0, reason: `Cancelled for maintenance: ${b.reason}` } });
  }
  const block = await MaintenanceBlock.create({ facility: facility._id, date: b.date, start: b.start, end: b.end, reason: b.reason, createdBy: req.user._id });
  res.status(201).json({ block, cancelled: affected.length });
});

/* DELETE /api/maintenance/:id -> 204 */
router.delete('/:id', async (req, res) => {
  if (!isObjectId(req.params.id)) throw invalid({}, 'A valid block id is required.');
  const removed = await MaintenanceBlock.findByIdAndDelete(req.params.id);
  if (!removed) throw notFound('Maintenance block not found.');
  res.status(204).end();
});

export default router;
