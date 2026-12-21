import { Router } from 'express';
import mongoose from 'mongoose';
import Booking, { STATUSES, ACTIVE_STATUSES } from '../models/Booking.js';
import Facility from '../models/Facility.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { bodyObject } from '../middleware/common.js';
import { MAX_REPEAT } from '../config.js';
import { completePastBookings } from '../services/schedule.js';
import { validateBooking, needsApproval, costOf, calcCancellation } from '../services/bookingRules.js';
import { bookingToJSON } from '../services/serializers.js';
import { addDays, validDate, isPast, hourOf } from '../utils/time.js';
import { str, toInt, isObjectId, escapeRegex } from '../utils/validate.js';
import { invalid, notFound, forbidden, conflict } from '../utils/errors.js';

const router = Router();
router.use(authenticate);                                // guests get 401 on every booking route

/* Loads a booking and checks ownership: a Member may only touch their own; a Manager may touch any (403 / 404). */
async function loadOwned(req) {
  const { id } = req.params;
  if (!isObjectId(id)) throw invalid({}, 'A valid booking id is required.');
  const b = await Booking.findById(id).populate('facility', 'name');
  if (!b) throw notFound('Booking not found.');
  if (req.user.role !== 'Manager' && String(b.user) !== String(req.user._id)) throw forbidden('You can only manage your own bookings.');
  return b;
}

/* A Member books with their own account: name and email default to it, and the email must match it */
function withMemberDefaults(req, body) {
  const input = { ...body };
  if (!str(input.memberName)) input.memberName = req.user.name;
  if (!str(input.email)) input.email = req.user.email;
  return input;
}
function checkMemberEmail(req, data, errors) {
  if (!errors.email && data.email !== req.user.email) errors.email = `Use the email you are signed in with (${req.user.email}).`;
}

/* ---------- READ ---------- */
/* GET /api/bookings?status=&date=&facility=&q=   Member: own bookings only. Manager: all. */
router.get('/', async (req, res) => {
  await completePastBookings();
  const filter = req.user.role === 'Manager' ? {} : { user: req.user._id };
  const status = str(req.query.status);
  const date = str(req.query.date);
  const facility = str(req.query.facility);
  const q = str(req.query.q).slice(0, 40);
  const errors = {};
  if (status) { if (STATUSES.includes(status)) filter.status = status; else errors.status = 'Unknown status.'; }
  if (date) { if (validDate(date)) filter.date = date; else errors.date = 'Enter a valid date.'; }
  if (facility) { if (isObjectId(facility)) filter.facility = facility; else errors.facility = 'Unknown facility.'; }
  if (Object.keys(errors).length) throw invalid(errors, 'Invalid filter.');
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: 'i' };
    const ids = await Facility.find({ name: rx }).distinct('_id');
    filter.$or = [{ memberName: rx }, { teamName: rx }, { facility: { $in: ids } }, ...(req.user.role === 'Manager' ? [{ email: rx }] : [])];
  }
  const rows = await Booking.find(filter).sort({ date: 1, start: 1, _id: 1 }).populate('facility', 'name');
  res.json({ bookings: rows.map(bookingToJSON) });
});

router.get('/:id', async (req, res) => {
  await completePastBookings();
  res.json({ booking: bookingToJSON(await loadOwned(req)) });
});

/* ---------- CREATE ---------- */
/* POST /api/bookings   Member only.
   NEW in Assignment 3: "repeatWeeks" (1 to 4) books the same slot on consecutive weeks. It is all or nothing:
   every week is validated first, and if one week is unavailable no booking is created. */
router.post('/', requireRole('Member'), async (req, res) => {
  const body = withMemberDefaults(req, bodyObject(req));
  const repeat = body.repeatWeeks === undefined || body.repeatWeeks === '' ? 1 : toInt(body.repeatWeeks);
  if (repeat === null || repeat < 1 || repeat > MAX_REPEAT) throw invalid({ repeatWeeks: `Choose 1 to ${MAX_REPEAT} weeks.` });

  const first = await validateBooking(body);
  checkMemberEmail(req, first.data, first.errors);
  if (Object.keys(first.errors).length) throw invalid(first.errors);

  const plans = [first];
  const problems = [];
  for (let i = 1; i < repeat; i++) {
    const date = addDays(first.data.date, 7 * i);
    const r = await validateBooking({ ...body, date });
    if (Object.keys(r.errors).length) problems.push({ week: i + 1, date, error: Object.values(r.errors)[0] });
    plans.push(r);
  }
  if (problems.length) {
    throw invalid({ repeatWeeks: 'Some of the weekly dates are not available. Nothing was booked.' }, 'Please fix the errors in the form.', { occurrences: problems });
  }

  const seriesId = repeat > 1 ? new mongoose.Types.ObjectId().toString() : null;
  const created = [];
  try {
    for (const { data, facility } of plans) {
      created.push(await Booking.create({
        facility: facility._id, user: req.user._id, memberName: data.memberName, email: data.email,
        date: data.date, start: data.start, duration: data.duration, type: data.type,
        teamName: data.type === 'Team' ? data.teamName : '', players: data.type === 'Team' ? data.players : 0,
        status: needsApproval(data) ? 'Pending' : 'Approved', cost: costOf(facility, data.duration), seriesId,
      }));
    }
  } catch (err) {
    if (created.length) await Booking.deleteMany({ _id: { $in: created.map((c) => c._id) } });   // keep it all or nothing
    if (err.code === 11000) throw invalid({ start: 'Someone just booked that time. Please choose another slot.' });
    throw err;
  }
  const out = created.map((c) => ({ ...bookingToJSON(c), facilityName: first.facility.name }));
  res.status(201).json({ booking: out[0], bookings: out, seriesId });
});

/* ---------- UPDATE (change date/time of an own Pending booking) ---------- */
router.put('/:id', requireRole('Member'), async (req, res) => {
  const booking = await loadOwned(req);
  if (booking.status !== 'Pending') throw conflict('Only Pending bookings can be changed.');
  const body = withMemberDefaults(req, bodyObject(req));
  const { data, errors, facility } = await validateBooking(body, { ignoreId: booking._id });
  checkMemberEmail(req, data, errors);
  if (Object.keys(errors).length) throw invalid(errors);

  // An edit never upgrades a Pending booking: the manager still decides
  Object.assign(booking, {
    facility: facility._id, memberName: data.memberName, email: data.email, date: data.date, start: data.start,
    duration: data.duration, type: data.type, teamName: data.type === 'Team' ? data.teamName : '',
    players: data.type === 'Team' ? data.players : 0, cost: costOf(facility, data.duration), status: 'Pending',
  });
  try {
    await booking.save();
  } catch (err) {
    if (err.code === 11000) throw invalid({ start: 'Someone just booked that time. Please choose another slot.' });
    throw err;
  }
  res.json({ booking: { ...bookingToJSON(booking), facilityName: facility.name } });
});

/* ---------- CANCEL (Member) ---------- */
/* POST /api/bookings/:id/cancel   optional body { "series": true } cancels every upcoming booking of the series */
router.post('/:id/cancel', requireRole('Member'), async (req, res) => {
  const booking = await loadOwned(req);
  if (!ACTIVE_STATUSES.includes(booking.status)) throw conflict('Only Pending or Approved bookings can be cancelled.');
  if (!calcCancellation(booking).allowed) throw conflict('This booking has already started and cannot be cancelled.');

  let targets = [booking];
  if (req.body?.series === true && booking.seriesId) {
    targets = await Booking.find({ seriesId: booking.seriesId, user: req.user._id, active: true }).populate('facility', 'name');
    targets = targets.filter((t) => calcCancellation(t).allowed);
  }
  for (const t of targets) {
    t.fee = calcCancellation(t).fee;
    t.status = 'Cancelled';
    await t.save();
  }
  const updated = targets.map(bookingToJSON);
  res.json({ booking: updated.find((u) => u.id === String(booking._id)), bookings: updated });
});

/* ---------- APPROVE / REJECT (Manager) ---------- */
router.post('/:id/approve', requireRole('Manager'), async (req, res) => {
  const booking = await loadOwned(req);
  if (booking.status !== 'Pending') throw conflict('Only Pending bookings can be approved or rejected.');
  if (isPast(booking.date, hourOf(booking.start))) throw conflict('The start time has passed. Reject this request or let it expire.');
  booking.status = 'Approved';
  await booking.save();
  res.json({ booking: bookingToJSON(booking) });
});

router.post('/:id/reject', requireRole('Manager'), async (req, res) => {
  const booking = await loadOwned(req);
  if (booking.status !== 'Pending') throw conflict('Only Pending bookings can be approved or rejected.');
  const reason = str(bodyObject(req).reason);
  if (!reason || reason.length > 200) throw invalid({ reason: 'Please enter a reason (1 to 200 characters).' }, 'Enter a reason (1 to 200 characters).');
  booking.status = 'Rejected';
  booking.reason = reason;
  await booking.save();
  res.json({ booking: bookingToJSON(booking) });
});

/* ---------- DELETE (remove a finished booking from the list) ---------- */
router.delete('/:id', async (req, res) => {
  const booking = await loadOwned(req);
  if (ACTIVE_STATUSES.includes(booking.status)) throw conflict('Cancel the booking first. Only Cancelled, Rejected or Completed bookings can be removed.');
  await booking.deleteOne();
  res.status(204).end();
});

export default router;
