/* Convenience validation in the browser (the server validates everything again). Same rules as the server. */
import { addDays } from './format.js';

export const NAME_PATTERN = /^[A-Za-z .'\-]{2,40}$/;
export const TEAM_PATTERN = /^[A-Za-z0-9 .'\-]{2,40}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateBookingForm(v, { facility, config, editing = false }) {
  const e = {};
  if (!v.memberName.trim()) e.memberName = 'This field is required.';
  else if (!NAME_PATTERN.test(v.memberName.trim())) e.memberName = '2 to 40 letters, spaces, apostrophes or hyphens.';

  if (!v.email.trim()) e.email = 'This field is required.';
  else if (!EMAIL_PATTERN.test(v.email.trim())) e.email = 'Enter a valid value, for example name@example.com.';

  if (!v.facilityId) e.facilityId = 'Choose a facility.';

  if (!v.date) e.date = 'This field is required.';
  else if (config && v.date < config.today) e.date = 'The date cannot be in the past.';
  else if (config && v.date > addDays(config.today, config.maxDaysAhead)) e.date = `Bookings are only possible in the next ${config.maxDaysAhead} days.`;

  if (!v.start) e.start = 'Choose a start time.';
  const duration = Number(v.duration);
  if (!Number.isInteger(duration) || duration < 1 || (config && duration > config.maxDuration)) e.duration = 'Choose a duration.';
  if (config && v.start && Number.isInteger(duration) && Number(v.start.slice(0, 2)) + duration > config.closeHour) {
    e.start = `The booking must end by ${config.closeHour}:00.`;
  }

  if (v.type === 'Team') {
    if (!v.teamName.trim()) e.teamName = 'This field is required.';
    else if (!TEAM_PATTERN.test(v.teamName.trim())) e.teamName = '2 to 40 letters, numbers, spaces, apostrophes or hyphens.';
    const players = Number(v.players);
    if (!Number.isInteger(players) || players < 1) e.players = 'Enter the number of players (at least 1).';
    else if (facility && players > facility.capacity) e.players = `${facility.name} holds at most ${facility.capacity} players.`;
  }
  if (!editing) {
    const weeks = Number(v.repeatWeeks);
    if (!Number.isInteger(weeks) || weeks < 1 || (config && weeks > config.maxRepeatWeeks)) e.repeatWeeks = 'Choose how many weeks.';
  }
  return e;
}

export function validateAuth({ mode, name, email, password }) {
  const e = {};
  if (mode === 'register') {
    if (!name.trim()) e.name = 'This field is required.';
    else if (!NAME_PATTERN.test(name.trim())) e.name = '2 to 40 letters, spaces, apostrophes or hyphens.';
  }
  if (!email.trim()) e.email = 'This field is required.';
  else if (!EMAIL_PATTERN.test(email.trim())) e.email = 'Enter a valid email address.';
  if (!password) e.password = 'This field is required.';
  else if (mode === 'register') {
    if (password.length < 8 || password.length > 72) e.password = 'Use 8 to 72 characters.';
    else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) e.password = 'Use at least one letter and one number.';
  }
  return e;
}
