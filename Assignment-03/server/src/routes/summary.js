import { Router } from 'express';
import Booking from '../models/Booking.js';
import Facility from '../models/Facility.js';
import { authenticate } from '../middleware/auth.js';
import { OPEN_HOUR, CLOSE_HOUR } from '../config.js';
import { completePastBookings } from '../services/schedule.js';
import { bookingToJSON } from '../services/serializers.js';
import { todayString, addDays } from '../utils/time.js';

const router = Router();
router.use(authenticate);

const EARNING = ['Approved', 'Completed'];     // statuses whose cost counts as income

/* GET /api/summary   NEW in Assignment 3: a role-aware summary view built with MongoDB aggregation.
   Member: their own totals and next bookings. Manager: totals for everyone, per-facility income and a 7-day load. */
router.get('/', async (req, res) => {
  await completePastBookings();
  const isManager = req.user.role === 'Manager';
  const scope = isManager ? {} : { user: req.user._id };
  const today = todayString();
  const weekEnd = addDays(today, 6);

  const [statusRows, money, upcoming] = await Promise.all([
    Booking.aggregate([{ $match: scope }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Booking.aggregate([{ $match: scope }, { $group: {
      _id: null,
      income: { $sum: { $cond: [{ $in: ['$status', EARNING] }, '$cost', 0] } },
      fees: { $sum: '$fee' },
    } }]),
    Booking.find({ ...scope, active: true, date: { $gte: today } }).sort({ date: 1, start: 1 }).limit(5).populate('facility', 'name'),
  ]);

  const byStatus = { Pending: 0, Approved: 0, Rejected: 0, Cancelled: 0, Completed: 0 };
  for (const r of statusRows) byStatus[r._id] = r.count;
  const out = {
    scope: isManager ? 'all' : 'mine',
    today,
    totals: {
      bookings: Object.values(byStatus).reduce((a, b) => a + b, 0),
      byStatus,
      income: money[0]?.income ?? 0,
      fees: money[0]?.fees ?? 0,
      awaitingApproval: byStatus.Pending,
    },
    upcoming: upcoming.map(bookingToJSON),
  };

  if (isManager) {
    const [perFacility, week, facilities] = await Promise.all([
      Booking.aggregate([
        { $match: { status: { $in: EARNING } } },
        { $group: { _id: '$facility', bookings: { $sum: 1 }, hours: { $sum: '$duration' }, income: { $sum: '$cost' } } },
      ]),
      Booking.aggregate([
        { $match: { active: true, date: { $gte: today, $lte: weekEnd } } },
        { $group: { _id: { facility: '$facility', date: '$date' }, hours: { $sum: '$duration' }, bookings: { $sum: 1 } } },
      ]),
      Facility.find().sort({ slug: 1 }),
    ]);
    const capacityHours = (CLOSE_HOUR - OPEN_HOUR) * 7;
    out.facilities = facilities.map((f) => {
      const p = perFacility.find((x) => String(x._id) === String(f._id));
      const hoursNext7 = week.filter((w) => String(w._id.facility) === String(f._id)).reduce((a, w) => a + w.hours, 0);
      return {
        id: String(f._id), name: f.name, type: f.type,
        bookings: p?.bookings ?? 0, hoursBooked: p?.hours ?? 0, income: p?.income ?? 0,
        utilisationNext7Days: Math.round((hoursNext7 / capacityHours) * 100),
      };
    });
    out.days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i);
      return { date, bookings: week.filter((w) => w._id.date === date).reduce((a, w) => a + w.bookings, 0) };
    });
  }
  res.json(out);
});

export default router;
