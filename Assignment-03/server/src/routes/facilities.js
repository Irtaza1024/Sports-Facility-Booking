import { Router } from 'express';
import Facility from '../models/Facility.js';
import Booking from '../models/Booking.js';
import MaintenanceBlock from '../models/MaintenanceBlock.js';
import { MAX_DURATION, CLOSE_HOUR } from '../config.js';
import { completePastBookings, daySlots, findConflictIn, conflictMessage, findNextSlot, loadRange } from '../services/schedule.js';
import { validDate, validStartTime, hourOf, hourLabel, isPast } from '../utils/time.js';
import { isObjectId, toInt, escapeRegex } from '../utils/validate.js';
import { invalid, notFound } from '../utils/errors.js';

const router = Router();
const qs = (v) => (typeof v === 'string' ? v.trim() : '');

/* GET /api/facilities?type=&minCapacity=&q=&date=YYYY-MM-DD&free=1
   Public. Filtering, search and free-slot counts are done by the server. */
router.get('/', async (req, res) => {
  await completePastBookings();
  const type = qs(req.query.type);
  const q = qs(req.query.q).slice(0, 40);
  const minCap = toInt(req.query.minCapacity);
  const date = validDate(qs(req.query.date)) ? qs(req.query.date) : null;
  const onlyFree = qs(req.query.free) === '1';

  const filter = {};
  if (type) filter.type = type;
  if (minCap && minCap > 0) filter.capacity = { $gte: minCap };
  if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { type: { $regex: escapeRegex(q), $options: 'i' } }];
  const found = await Facility.find(filter).sort({ slug: 1 });

  let list = found.map((f) => ({ ...f.toJSON(), freeSlots: null }));
  if (date) {
    const [bookings, blocks] = await Promise.all([
      Booking.find({ date, active: true }).select('facility date start duration status').lean(),
      MaintenanceBlock.find({ date }).lean(),
    ]);
    list = list.map((f) => {
      const free = daySlots(
        bookings.filter((b) => String(b.facility) === f.id), blocks.filter((b) => String(b.facility) === f.id), date,
      ).filter((s) => s.status === 'Available').length;
      return { ...f, freeSlots: free };
    });
    if (onlyFree) list = list.filter((f) => f.freeSlots > 0);
  }

  res.json({
    facilities: list,
    total: await Facility.countDocuments(),
    types: await Facility.distinct('type').then((t) => t.sort()),
    maintenanceBlocks: await MaintenanceBlock.countDocuments(),
  });
});

/* GET /api/facilities/:id/availability?date=&start=&duration=&ignore=
   Daily schedule plus an optional live conflict check with the next free slot. No personal data, so it is public. */
router.get('/:id/availability', async (req, res) => {
  if (!isObjectId(req.params.id)) throw notFound('Facility not found.');
  const facility = await Facility.findById(req.params.id);
  if (!facility) throw notFound('Facility not found.');
  const date = qs(req.query.date);
  if (!validDate(date)) throw invalid({ date: 'Enter a valid date.' }, 'A valid date (YYYY-MM-DD) is required.');
  await completePastBookings();

  const { bookings, blocks } = await loadRange(facility._id, date, date);
  const out = { facility: { id: String(facility._id), name: facility.name }, date, slots: daySlots(bookings, blocks, date), check: null };

  const start = qs(req.query.start);
  const duration = toInt(req.query.duration);
  const ignore = isObjectId(qs(req.query.ignore)) ? qs(req.query.ignore) : null;
  if (validStartTime(start) && duration >= 1 && duration <= MAX_DURATION) {
    const startH = hourOf(start);
    if (startH + duration > CLOSE_HOUR) {
      out.check = { state: 'closed', message: `This booking would end after closing time (${hourLabel(CLOSE_HOUR)}).` };
    } else if (isPast(date, startH)) {
      out.check = { state: 'past', message: 'That time is in the past.' };
    } else {
      const c = findConflictIn(bookings, blocks, date, startH, duration, ignore);
      out.check = c
        ? { state: 'conflict', message: conflictMessage(c), next: await findNextSlot(facility._id, date, startH, duration, ignore) }
        : { state: 'free', message: '✔ This time is free.' };
    }
  }
  res.json(out);
});

export default router;
