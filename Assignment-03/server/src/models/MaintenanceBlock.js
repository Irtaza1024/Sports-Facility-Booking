import mongoose from 'mongoose';

/* PHP table "maintenance_blocks" -> collection "maintenanceblocks" */
const blockSchema = new mongoose.Schema({
  facility: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  start: { type: String, required: true, match: /^([01]\d|2[0-3]):00$/ },
  end: { type: String, required: true, match: /^([01]\d|2[0-3]):00$|^24:00$/ },
  reason: { type: String, required: true, trim: true, maxlength: 80 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

blockSchema.index({ facility: 1, date: 1 });

blockSchema.set('toJSON', {
  transform: (_doc, r) => ({
    id: String(r._id), facilityId: String(r.facility?._id ?? r.facility), date: r.date,
    start: r.start, end: r.end, reason: r.reason,
  }),
});

export default mongoose.model('MaintenanceBlock', blockSchema);
