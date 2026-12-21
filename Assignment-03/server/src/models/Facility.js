import mongoose from 'mongoose';

/* PHP table "facilities" -> collection "facilities" (text id 'f1' becomes the unique "slug") */
const facilitySchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  type: { type: String, required: true, trim: true, maxlength: 30 },
  capacity: { type: Number, required: true, min: 1, validate: Number.isInteger },
  pricePerHour: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
}, { timestamps: true });

facilitySchema.set('toJSON', {
  transform: (_doc, ret) => ({
    id: String(ret._id), slug: ret.slug, name: ret.name, type: ret.type,
    capacity: ret.capacity, pricePerHour: ret.pricePerHour, status: ret.status,
  }),
});

export default mongoose.model('Facility', facilitySchema);
