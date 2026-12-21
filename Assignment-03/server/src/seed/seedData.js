/* Seed / demo data: the same 8 facilities, 9 bookings and 2 maintenance blocks as Assignment 2 (dates relative to today),
   plus the Manager and four Member accounts. Used by `npm run seed` and by the tests. */
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Facility from '../models/Facility.js';
import Booking from '../models/Booking.js';
import MaintenanceBlock from '../models/MaintenanceBlock.js';
import { BCRYPT_ROUNDS } from '../config.js';
import { todayString, addDays } from '../utils/time.js';

export const MANAGER_EMAIL = 'manager@uni.edu';

const FACILITIES = [
  ['f1', 'Court A', 'Basketball', 10, 20],
  ['f2', 'Court B', 'Badminton', 4, 12],
  ['f3', 'Main Pitch', 'Football', 22, 40],
  ['f4', 'Tennis Court 1', 'Tennis', 4, 18],
  ['f5', 'Swimming Lane Pool', 'Swimming', 20, 15],
  ['f6', 'Squash Court', 'Squash', 2, 10],
  ['f7', 'Table Tennis Hall', 'Table Tennis', 4, 8],
  ['f8', 'Volleyball Court', 'Volleyball', 12, 25],
];

const MEMBERS = [
  ['Sam Student', 'student@uni.edu'], ['Lina Captain', 'lina@uni.edu'],
  ['Omar Khan', 'omar@uni.edu'], ['Maya Ortiz', 'maya@uni.edu'],
];

/* [facility, member email, day offset, start, duration, type, team, players, status, reason] */
const BOOKINGS = [
  ['f2', 'student@uni.edu', 1, '09:00', 1, 'Individual', '', 0, 'Approved', ''],
  ['f4', 'student@uni.edu', 3, '14:00', 3, 'Individual', '', 0, 'Pending', ''],
  ['f3', 'lina@uni.edu', 4, '16:00', 2, 'Team', 'Falcons FC', 18, 'Pending', ''],
  ['f1', 'omar@uni.edu', 2, '10:00', 1, 'Individual', '', 0, 'Approved', ''],
  ['f3', 'lina@uni.edu', 5, '18:00', 3, 'Team', 'Eagles', 15, 'Rejected', 'Pitch reserved for a league match.'],
  ['f6', 'student@uni.edu', 6, '12:00', 1, 'Individual', '', 0, 'Cancelled', ''],
  ['f5', 'maya@uni.edu', 1, '08:00', 2, 'Individual', '', 0, 'Approved', ''],
  ['f8', 'student@uni.edu', 7, '17:00', 3, 'Individual', '', 0, 'Pending', ''],
  ['f1', 'student@uni.edu', -2, '11:00', 1, 'Individual', '', 0, 'Approved', ''],   // past: becomes Completed
];

export async function seedDatabase({ managerPassword, memberPassword }) {
  await Promise.all([User.deleteMany({}), Facility.deleteMany({}), Booking.deleteMany({}), MaintenanceBlock.deleteMany({})]);
  await Booking.syncIndexes();

  const hash = (p) => bcrypt.hash(p, BCRYPT_ROUNDS);
  const manager = await User.create({ name: 'Facility Manager', email: MANAGER_EMAIL, role: 'Manager', passwordHash: await hash(managerPassword) });
  const memberHash = await hash(memberPassword);
  const members = {};
  for (const [name, email] of MEMBERS) members[email] = await User.create({ name, email, role: 'Member', passwordHash: memberHash });

  const facilities = {};
  for (const [slug, name, type, capacity, pricePerHour] of FACILITIES) {
    facilities[slug] = await Facility.create({ slug, name, type, capacity, pricePerHour, status: 'Open' });
  }

  const today = todayString();
  for (const [slug, email, days, start, duration, type, teamName, players, status, reason] of BOOKINGS) {
    const f = facilities[slug];
    const u = members[email];
    await Booking.create({
      facility: f._id, user: u._id, memberName: u.name, email, date: addDays(today, days), start, duration, type,
      teamName, players, status, cost: f.pricePerHour * duration, fee: 0, reason,
    });
  }

  await MaintenanceBlock.create({ facility: facilities.f2._id, date: addDays(today, 2), start: '13:00', end: '16:00', reason: 'Net replacement', createdBy: manager._id });
  await MaintenanceBlock.create({ facility: facilities.f1._id, date: addDays(today, 3), start: '08:00', end: '10:00', reason: 'Floor polishing', createdBy: manager._id });

  return { facilities: FACILITIES.length, bookings: BOOKINGS.length, blocks: 2, users: MEMBERS.length + 1, ids: { facilities, members, manager } };
}
