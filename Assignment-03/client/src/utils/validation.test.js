import { describe, it, expect } from 'vitest';
import { validateBookingForm, validateAuth } from './validation.js';
import { addDays } from './format.js';

const config = { today: '2026-12-18', maxDaysAhead: 30, maxDuration: 3, closeHour: 22, maxRepeatWeeks: 4 };
const facility = { id: 'f1', name: 'Court B', capacity: 4 };
const good = { memberName: 'Sam Student', email: 'sam@uni.edu', facilityId: 'f1', date: '2026-12-20', start: '10:00', duration: '1', type: 'Individual', teamName: '', players: '', repeatWeeks: '1' };

describe('validateBookingForm', () => {
  it('accepts a valid booking', () => {
    expect(validateBookingForm(good, { facility, config })).toEqual({});
  });
  it('reports missing and invalid fields', () => {
    const e = validateBookingForm({ ...good, memberName: '', email: 'abc', facilityId: '', date: '2026-12-01', start: '' }, { facility, config });
    expect(Object.keys(e).sort()).toEqual(['date', 'email', 'facilityId', 'memberName', 'start']);
  });
  it('rejects a booking that ends after closing time', () => {
    expect(validateBookingForm({ ...good, start: '21:00', duration: '2' }, { facility, config }).start).toMatch(/end by 22:00/);
  });
  it('checks team fields and the capacity of the facility', () => {
    const e = validateBookingForm({ ...good, type: 'Team', teamName: '', players: '9' }, { facility, config });
    expect(e.teamName).toBeDefined();
    expect(e.players).toMatch(/at most 4/);
  });
  it('limits the date to the booking window', () => {
    expect(validateBookingForm({ ...good, date: '2027-02-01' }, { facility, config }).date).toMatch(/next 30 days/);
  });
  it('limits weekly repeats and ignores them when editing', () => {
    expect(validateBookingForm({ ...good, repeatWeeks: '9' }, { facility, config }).repeatWeeks).toBeDefined();
    expect(validateBookingForm({ ...good, repeatWeeks: '9' }, { facility, config, editing: true }).repeatWeeks).toBeUndefined();
  });
});

describe('validateAuth', () => {
  it('requires a strong enough password only when registering', () => {
    expect(validateAuth({ mode: 'login', email: 'a@b.co', password: 'x' })).toEqual({});
    expect(validateAuth({ mode: 'register', name: 'Sam Student', email: 'a@b.co', password: 'abcdefgh' }).password).toMatch(/letter and one number/);
    expect(validateAuth({ mode: 'register', name: 'S', email: 'bad', password: '' })).toMatchObject({ name: expect.any(String), email: expect.any(String), password: expect.any(String) });
  });
});

describe('addDays', () => {
  it('moves across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
  });
});
