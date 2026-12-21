import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app, request, setupDb, teardownDb, day } from './helpers.js';

describe('Facilities and availability (public)', () => {
  let ids;
  before(async () => { ids = (await setupDb('sfb_test_facilities')).facilities; });
  after(teardownDb);

  it('F01 lists the 8 seeded facilities without signing in', async () => {
    const res = await request(app).get('/api/facilities');
    assert.equal(res.status, 200);
    assert.equal(res.body.facilities.length, 8);
    assert.equal(res.body.total, 8);
    assert.ok(res.body.types.includes('Badminton'));
  });

  it('F02 filters by type and by minimum capacity', async () => {
    const t = await request(app).get('/api/facilities').query({ type: 'Football' });
    assert.deepEqual(t.body.facilities.map((f) => f.name), ['Main Pitch']);
    const c = await request(app).get('/api/facilities').query({ minCapacity: 20 });
    assert.ok(c.body.facilities.every((f) => f.capacity >= 20));
    assert.equal(c.body.facilities.length, 2);
  });

  it('F03 search by name (q) is case-insensitive and treats special characters as text', async () => {
    const res = await request(app).get('/api/facilities').query({ q: 'court' });
    assert.ok(res.body.facilities.length >= 4);
    const weird = await request(app).get('/api/facilities').query({ q: '.*' });
    assert.equal(weird.status, 200);
    assert.equal(weird.body.facilities.length, 0);
  });

  it('F04 free-slot counts for a date and the "only free" filter', async () => {
    const date = day(2);       // Court B (f2) has a 13:00-16:00 maintenance block on this day
    const res = await request(app).get('/api/facilities').query({ date, free: 1 });
    const courtB = res.body.facilities.find((f) => f.id === ids.f2);
    assert.equal(courtB.freeSlots, 14 - 3);
    const none = await request(app).get('/api/facilities').query({ minCapacity: 999, date });
    assert.equal(none.body.facilities.length, 0);            // empty state
  });

  it('F05 availability returns hourly slots with maintenance marked', async () => {
    const res = await request(app).get(`/api/facilities/${ids.f2}/availability`).query({ date: day(2) });
    assert.equal(res.status, 200);
    assert.equal(res.body.slots.length, 14);
    assert.equal(res.body.slots.find((s) => s.hour === 14).status, 'Maintenance');
    assert.equal(res.body.check, null);
  });

  it('F06 live check reports a conflict and suggests the next free slot', async () => {
    const res = await request(app).get(`/api/facilities/${ids.f2}/availability`).query({ date: day(2), start: '14:00', duration: 1 });
    assert.equal(res.body.check.state, 'conflict');
    assert.match(res.body.check.message, /maintenance/);
    assert.deepEqual(res.body.check.next, { date: day(2), start: '16:00' });
    const free = await request(app).get(`/api/facilities/${ids.f2}/availability`).query({ date: day(15), start: '10:00', duration: 2 });
    assert.equal(free.body.check.state, 'free');
  });

  it('F07 unknown facility is 404 and a bad date is 422', async () => {
    assert.equal((await request(app).get('/api/facilities/000000000000000000000000/availability').query({ date: day(1) })).status, 404);
    assert.equal((await request(app).get('/api/facilities/not-an-id/availability').query({ date: day(1) })).status, 404);
    assert.equal((await request(app).get(`/api/facilities/${ids.f1}/availability`).query({ date: '2026-13-45' })).status, 422);
  });
});
