import mongoose from 'mongoose';
import { hourOf } from '../utils/time.js';

export const STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'];
export const ACTIVE_STATUSES = ['Pending', 'Approved'];   // statuses that block a slot

/* PHP table "bookings" -> collection "bookings".
   facility_id -> facility (ObjectId reference), and the owner is now a user reference (not just an email). */
const bookingSchema = new mongoose.Schema({
  facility: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  memberName: { type: String, required: true, trim: true, match: /^[A-Za-z .'\-]{2,40}$/ },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  start: { type: String, required: true, match: /^([01]\d|2[0-3]):00$/ },
  duration: { type: Number, required: true, min: 1, max: 3, validate: Number.isInteger },
  type: { type: String, required: true, enum: ['Individual', 'Team'] },
  teamName: { type: String, default: '', trim: true, maxlength: 40 },
  players: { type: Number, default: 0, min: 0 },
  status: { type: String, required: true, enum: STATUSES },
  cost: { type: Number, required: true, min: 0 },
  fee: { type: Number, default: 0, min: 0 },
  reason: { type: String, default: '', maxlength: 200 },
  seriesId: { type: String, default: null },                // NEW: groups weekly recurring bookings
  /* One key per occupied hour, e.g. "<facilityId>|2026-12-20|10". A unique partial index on these keys makes
     double booking impossible even when two requests arrive at the same moment (replaces BEGIN IMMEDIATE). */
  slotKeys: { type: [String], default: [] },
  active: { type: Boolean, default: false },
}, { timestamps: true });

bookingSchema.pre('validate', function setSlotKeys() {
  this.active = ACTIVE_STATUSES.includes(this.status);
  const s = hourOf(this.start);
  this.slotKeys = Array.from({ length: this.duration || 0 }, (_, i) => `${this.facility._id ?? this.facility}|${this.date}|${s + i}`);
});

bookingSchema.index({ slotKeys: 1 }, { unique: true, partialFilterExpression: { active: true } });
bookingSchema.index({ facility: 1, date: 1 });
bookingSchema.index({ user: 1, date: 1 });
bookingSchema.index({ seriesId: 1 });

export default mongoose.model('Booking', bookingSchema);
