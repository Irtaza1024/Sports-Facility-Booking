import mongoose from 'mongoose';

/* PHP table "users" -> collection "users". Members now have real accounts with hashed passwords. */
const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 40 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },   // never returned by default
  role: { type: String, required: true, enum: ['Member', 'Manager'], default: 'Member' },
}, { timestamps: true });

userSchema.set('toJSON', {
  transform: (_doc, ret) => ({ id: String(ret._id), name: ret.name, email: ret.email, role: ret.role }),
});

export default mongoose.model('User', userSchema);
