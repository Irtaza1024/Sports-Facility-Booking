/* npm run seed : empties the database and loads the demo data.
   Passwords come from SEED_MANAGER_PASSWORD and SEED_MEMBER_PASSWORD (environment or .env).
   If one is missing, a random one is generated and printed once. It is never written to a file. */
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MONGODB_URI } from '../config.js';
import { seedDatabase, MANAGER_EMAIL } from './seedData.js';

const pick = (name) => {
  const v = process.env[name];
  if (v) return { value: v, generated: false };
  return { value: crypto.randomBytes(6).toString('hex') + 'A1', generated: true };
};

const manager = pick('SEED_MANAGER_PASSWORD');
const member = pick('SEED_MEMBER_PASSWORD');

await mongoose.connect(MONGODB_URI, { serverSelectionTimeoutMS: 8000 });
const r = await seedDatabase({ managerPassword: manager.value, memberPassword: member.value });
console.log(`Database "${mongoose.connection.name}" seeded: ${r.facilities} facilities, ${r.bookings} bookings, ${r.blocks} maintenance blocks, ${r.users} users.`);
console.log(`Manager: ${MANAGER_EMAIL}  password: ${manager.generated ? manager.value + '   (generated, shown only now)' : '(from SEED_MANAGER_PASSWORD)'}`);
console.log(`Members: student@uni.edu, lina@uni.edu, omar@uni.edu, maya@uni.edu  password: ${member.generated ? member.value + '   (generated, shown only now)' : '(from SEED_MEMBER_PASSWORD)'}`);
await mongoose.disconnect();
