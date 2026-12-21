/* Server-side validation and pricing of a booking request (ported from validate_booking() in lib.php). */
import Facility from '../models/Facility.js';
import { OPEN_HOUR, CLOSE_HOUR, MAX_DURATION, MAX_DAYS_AHEAD, APPROVAL_OVER_HOURS,
         FREE_CANCEL_HOURS, LATE_CANCEL_FEE } from '../config.js';
import { todayString, addDays, validDate, validStartTime, hourOf, hourLabel, isPast, slotTimestamp } from '../utils/time.js';
import { now } from '../utils/clock.js';
import { str, toInt, isObjectId, NAME_PATTERN, TEAM_PATTERN, validEmail } from '../utils/validate.js';
import { findConflict, conflictMessage } from './schedule.js';

/* Returns { data, errors, facility }. errors maps field name -> message (empty when valid). */
export async function validateBooking(input, { ignoreId = null } = {}) {
  const e = {};
  const d = {
    memberName: str(input.memberName),
    email: str(input.email).toLowerCase(),
    facilityId: str(input.facilityId),
    date: str(input.date),
    start: str(input.start),
    duration: toInt(input.duration),
    type: str(input.type),
    teamName: str(input.teamName),
    players: input.players === undefined || input.players === '' ? 0 : toInt(input.players),
  };

  if (d.memberName === '') e.memberName = 'This field is required.';
  else if (!NAME_PATTERN.test(d.memberName)) e.memberName = '2 to 40 letters, spaces, apostrophes or hyphens.';

  if (d.email === '') e.email = 'This field is required.';
  else if (!validEmail(d.email)) e.email = 'Enter a valid value, for example name@example.com.';

  let facility = null;
  if (d.facilityId === '') {
    e.facilityId = 'Choose a facility.';
  } else if (!isObjectId(d.facilityId) || !(facility = await Facility.findById(d.facilityId))) {
    e.facilityId = 'That facility does not exist.';
  } else if (facility.status !== 'Open') {
    e.facilityId = 'That facility is not open for booking.';
  }

  if (d.date === '') e.date = 'This field is required.';
  else if (!validDate(d.date)) e.date = 'Enter a valid date.';
  else if (d.date < todayString()) e.date = 'The date cannot be in the past.';
  else if (d.date > addDays(todayString(), MAX_DAYS_AHEAD)) e.date = `Bookings are only possible in the next ${MAX_DAYS_AHEAD} days.`;

  if (!validStartTime(d.start)) e.start = `Choose a start time between ${hourLabel(OPEN_HOUR)} and ${hourLabel(CLOSE_HOUR - 1)}.`;

  if (d.duration === null || d.duration < 1 || d.duration > MAX_DURATION) e.duration = `Duration must be 1 to ${MAX_DURATION} hours.`;

  if (!['Individual', 'Team'].includes(d.type)) {
    e.type = 'Booking type must be Individual or Team.';
  } else if (d.type === 'Team') {
    if (d.teamName === '') e.teamName = 'This field is required.';
    else if (!TEAM_PATTERN.test(d.teamName)) e.teamName = '2 to 40 letters, numbers, spaces, apostrophes or hyphens.';
    if (d.players === null || d.players < 1) e.players = 'Enter the number of players (at least 1).';
    else if (facility && d.players > facility.capacity) e.players = `${facility.name} holds at most ${facility.capacity} players.`;
  }

  if (facility && !e.date && !e.start && !e.duration && !e.facilityId) {
    const startH = hourOf(d.start);
    if (startH + d.duration > CLOSE_HOUR) {
      e.start = `The booking must be inside opening hours (${hourLabel(OPEN_HOUR)} to ${hourLabel(CLOSE_HOUR)}).`;
    } else if (isPast(d.date, startH)) {
      e.start = 'That time has already passed. Choose a future time.';
    } else {
      const c = await findConflict(facility._id, d.date, startH, d.duration, ignoreId);
      if (c) e.start = conflictMessage(c);
    }
  }
  return { data: d, errors: e, facility };
}

/* Team bookings and long bookings need the manager */
export const needsApproval = (d) => d.type === 'Team' || d.duration > APPROVAL_OVER_HOURS;

export const costOf = (facility, duration) => Math.round(facility.pricePerHour * duration * 100) / 100;

/* Cancellation policy: more than 24 h = free, 24 h or less = 50% fee, after the start = not allowed */
export function calcCancellation(b) {
  const hoursLeft = (slotTimestamp(b.date, hourOf(b.start)) - now()) / 3600000;
  if (hoursLeft <= 0) return { allowed: false, fee: 0 };
  if (hoursLeft > FREE_CANCEL_HOURS) return { allowed: true, fee: 0 };
  return { allowed: true, fee: Math.round(b.cost * LATE_CANCEL_FEE * 100) / 100 };
}
