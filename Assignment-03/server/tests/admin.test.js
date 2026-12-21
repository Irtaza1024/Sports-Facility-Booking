import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app, request, setupDb, teardownDb, loginMember, loginManager, bearer, bookingBody, day, Booking } from './helpers.js';

describe('Maintenance, summary and general API behaviour', () => {
  let ids, sam, manager;
  before(async () => {
    ids = (await setupDb('sfb_test_admin')).facilities;
    [sam, manager] = await Promise.all([loginMember('student@uni.edu'), loginManager()]);
  });
  after(teardownDb);

  const block = (token, body) => request(app).post('/api/maintenance').set(bearer(token)).send(body);

  /* ----- maintenance (Manager only) ----- */
  it('M01 maintenance is Manager-only: guest 401, Member 403, Manager 200', async () => {
    assert.equal((await request(app).get('/api/maintenance')).status, 401);
    assert.equal((await request(app).get('/api/maintenance').set(bearer(sam))).status, 403);
    assert.equal((await block(sam, { facilityId: ids.f1, date: day(9), start: '10:00', end: '12:00', reason: 'Hack' })).status, 403);
    assert.equal((await request(app).delete('/api/maintenance/000000000000000000000000').set(bearer(sam))).status, 403);
    const res = await request(app).get('/api/maintenance').set(bearer(manager));
    assert.equal(res.status, 200);
    assert.equal(res.body.blocks.length, 2);
  });

  it('M02 invalid blocks return 422 (end before start, bad facility, empty reason, past date)', async () => {
    const a = await block(manager, { facilityId: ids.f1, date: day(9), start: '12:00', end: '10:00', reason: 'x' });
    assert.equal(a.status, 422);
    assert.ok(a.body.fields.end);
    const b = await block(manager, { facilityId: 'nope', date: day(-1), start: '10:00', end: '11:00', reason: '' });
    assert.equal(b.status, 422);
    assert.ok(b.body.fields.facilityId && b.body.fields.date && b.body.fields.reason);
  });

  it('M03 a block that overlaps bookings needs confirmation (409), then cancels them with no fee', async () => {
    const made = await request(app).post('/api/bookings').set(bearer(sam)).send(bookingBody(ids.f1, { date: day(9), start: '11:00', duration: 2 }));
    assert.equal(made.status, 201);
    const warn = await block(manager, { facilityId: ids.f1, date: day(9), start: '10:00', end: '13:00', reason: 'Roof repair' });
    assert.equal(warn.status, 409);
    assert.equal(warn.body.needsConfirmation, true);
    assert.equal(warn.body.affected.length, 1);
    assert.equal(await Booking.countDocuments({ facility: ids.f1, date: day(9), status: 'Cancelled' }), 0);
    const done = await block(manager, { facilityId: ids.f1, date: day(9), start: '10:00', end: '13:00', reason: 'Roof repair', confirm: true });
    assert.equal(done.status, 201);
    assert.equal(done.body.cancelled, 1);
    const after = await request(app).get(`/api/bookings/${made.body.booking.id}`).set(bearer(sam));
    assert.equal(after.body.booking.status, 'Cancelled');
    assert.equal(after.body.booking.fee, 0);
    assert.match(after.body.booking.reason, /maintenance/);
  });

  it('M04 overlapping an existing block is 422; deleting a block is 204; unknown block is 404', async () => {
    const clash = await block(manager, { facilityId: ids.f1, date: day(9), start: '12:00', end: '14:00', reason: 'More work' });
    assert.equal(clash.status, 422);
    const list = (await request(app).get('/api/maintenance').set(bearer(manager))).body.blocks;
    const mine = list.find((b) => b.reason === 'Roof repair');
    assert.equal((await request(app).delete(`/api/maintenance/${mine.id}`).set(bearer(manager))).status, 204);
    assert.equal((await request(app).delete(`/api/maintenance/${mine.id}`).set(bearer(manager))).status, 404);
  });

  /* ----- summary view (NEW) ----- */
  it('S01 the summary needs sign-in; a Member gets only their own figures', async () => {
    assert.equal((await request(app).get('/api/summary')).status, 401);
    const res = await request(app).get('/api/summary').set(bearer(sam));
    assert.equal(res.status, 200);
    assert.equal(res.body.scope, 'mine');
    assert.equal(res.body.facilities, undefined);                   // manager-only data is not leaked
    assert.ok(res.body.totals.bookings >= 5);
    assert.ok(res.body.upcoming.every((b) => b.email === 'student@uni.edu'));
  });

  it('S02 the Manager summary has totals, income per facility and a 7-day load', async () => {
    const res = await request(app).get('/api/summary').set(bearer(manager));
    assert.equal(res.body.scope, 'all');
    assert.equal(res.body.facilities.length, 8);
    assert.equal(res.body.days.length, 7);
    const sumStatus = Object.values(res.body.totals.byStatus).reduce((a, b) => a + b, 0);
    assert.equal(sumStatus, res.body.totals.bookings);
    assert.equal(res.body.totals.bookings, await Booking.countDocuments());
    const incomeFromFacilities = res.body.facilities.reduce((a, f) => a + f.income, 0);
    assert.equal(incomeFromFacilities, res.body.totals.income);
    assert.ok(res.body.facilities.every((f) => f.utilisationNext7Days >= 0 && f.utilisationNext7Days <= 100));
  });

  /* ----- general behaviour ----- */
  it('G01 GET /api/config and GET /api return JSON', async () => {
    const c = await request(app).get('/api/config');
    assert.equal(c.status, 200);
    assert.equal(c.body.openHour, 8);
    assert.equal(c.body.maxRepeatWeeks, 4);
    assert.equal((await request(app).get('/api')).status, 200);
  });

  it('G02 a body that is not JSON is 415; broken JSON is 400; a JSON array is 400', async () => {
    const text = await request(app).post('/api/auth/login').set('Content-Type', 'text/plain').send('email=a');
    assert.equal(text.status, 415);
    const broken = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    assert.equal(broken.status, 400);
    const arr = await request(app).post('/api/auth/login').send([1, 2]);
    assert.equal(arr.status, 400);
  });

  it('G03 unknown routes are 404 JSON and unsupported methods are not served', async () => {
    const res = await request(app).get('/api/nothing-here');
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
    assert.equal((await request(app).put('/api/facilities')).status, 404);
  });

  it('G04 security headers are present and the server does not reveal Express', async () => {
    const res = await request(app).get('/api/config');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-powered-by'], undefined);
  });
});
