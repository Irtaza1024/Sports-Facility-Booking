import { ACTIVE_STATUSES } from '../models/Booking.js';
import { calcCancellation } from './bookingRules.js';

/* API shape of a booking (same field names as Assignment 2, plus facilityName and seriesId) */
export function bookingToJSON(b) {
  const populated = b.facility && b.facility.name !== undefined;
  const out = {
    id: String(b._id),
    facilityId: String(populated ? b.facility._id : b.facility),
    facilityName: populated ? b.facility.name : undefined,
    memberName: b.memberName,
    email: b.email,
    date: b.date,
    start: b.start,
    duration: b.duration,
    type: b.type,
    teamName: b.teamName,
    players: b.players,
    status: b.status,
    cost: b.cost,
    fee: b.fee,
    reason: b.reason,
    seriesId: b.seriesId || null,
  };
  if (ACTIVE_STATUSES.includes(b.status)) out.cancellation = calcCancellation(b);
  return out;
}
