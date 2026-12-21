/* Shared test setup. The tests need a running MongoDB (local or Atlas). Each test file uses its own database
   name, so files never disturb each other. Set MONGODB_URI_TEST to use another server (default: local). */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-secret';

import mongoose from 'mongoose';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { seedDatabase } = await import('../src/seed/seedData.js');
const { todayString, addDays } = await import('../src/utils/time.js');
const Booking = (await import('../src/models/Booking.js')).default;
const Facility = (await import('../src/models/Facility.js')).default;

export { request, mongoose, Booking, Facility, todayString, addDays };
export const PASSWORDS = { manager: 'Manager123', member: 'Member123' };
export const app = createApp();

export async function setupDb(dbName) {
  const uri = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017';
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 4000 });
  } catch (err) {
    throw new Error(`Cannot reach MongoDB at ${uri}. Start MongoDB (or set MONGODB_URI_TEST) and run the tests again. (${err.message})`);
  }
  const seeded = await seedDatabase({ managerPassword: PASSWORDS.manager, memberPassword: PASSWORDS.member });
  const f = Object.fromEntries(Object.entries(seeded.ids.facilities).map(([slug, doc]) => [slug, String(doc._id)]));
  return { facilities: f };
}

export async function teardownDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

export async function login(email, password) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}
export const loginMember = (email = 'student@uni.edu') => login(email, PASSWORDS.member);
export const loginManager = () => login('manager@uni.edu', PASSWORDS.manager);
export const bearer = (token) => ({ Authorization: `Bearer ${token}` });

/* A date well after the seed data (the seed uses days -2 to +7) */
export const day = (n) => addDays(todayString(), n);

export function bookingBody(facilityId, over = {}) {
  return { facilityId, date: day(12), start: '10:00', duration: 1, type: 'Individual', ...over };
}
