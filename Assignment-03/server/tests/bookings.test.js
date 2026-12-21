import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { app, request, setupDb, teardownDb, loginMember, loginManager, bearer, bookingBody, day, Booking } from './helpers.js';
import { setClock } from '../src/utils/clock.js';
import { slotTimestamp, addDays, todayString } from '../src/utils/time.js';

describe('Bookings', () => {
  let ids, sam, lina, manager;
  const post = (token, body) => request(app).post('/api/bookings').set(bearer(token)).send(body);

  before(async () => {
    ids = (await setupDb('sfb_test_bookings')).facilities;
    [sam, lina, manager] = await Promise.all([loginMember('student@uni.edu'), loginMember('lina@uni.edu'), loginManager()]);
  });
  after(teardownDb);

  /* ----- access control ----- */
  it('B01 guests get 401 on the booking routes', async () => {
    assert.equal((await request(app).get('/api/bookings')).status, 401);
    assert.equal((await request(app).post('/api/bookings').send(bookingBody(ids.f1))).status, 401);
    assert.equal((await request(app).post('/api/bookings/000000000000000000000000/cancel')).status, 401);
  });

  it('B02 a Manager cannot create a booking (Members book, Managers administer): 403', async () => {
    assert.equal((await post(manager, bookingBody(ids.f1))).status, 403);
  });

  /* ----- validation (server-side, browser checks are not enough) ----- */
  it('B03 an empty request returns 422 listing the missing fields', async () => {
    const res = await post(sam, {});
    assert.equal(res.status, 422);
    for (const f of ['facilityId', 'date', 'start', 'duration', 'type']) assert.ok(res.body.fields[f], `missing error for ${f}`);
  });

  it('B04 past date, duration 5 and someone else\'s email are rejected', async () => {
    const res = await post(sam, bookingBody(ids.f1, { date: day(-1), duration: 5, email: 'someone@else.edu' }));
    assert.equal(res.status, 422);
    assert.ok(res.body.fields.date && res.body.fields.duration && res.body.fields.email);
  });

  it('B05 team booking needs a team name and players within capacity', async () => {
    const res = await post(sam, bookingBody(ids.f2, { type: 'Team', teamName: '', players: 99 }));
    assert.equal(res.status, 422);
    assert.ok(res.body.fields.teamName && res.body.fields.players);
  });

  it('B06 SQL-style text and object values (NoSQL injection) are rejected, data stays readable', async () => {
    const a = await post(sam, bookingBody(ids.f1, { memberName: "Robert'); DROP TABLE bookings;--" }));
    assert.equal(a.status, 422);
    assert.ok(a.body.fields.memberName);
    const b = await post(sam, bookingBody(ids.f1, { facilityId: { $ne: null } }));
    assert.equal(b.status, 422);
    assert.equal((await request(app).get('/api/bookings').set(bearer(sam))).status, 200);
  });

  /* ----- create rules ----- */
  it('B07 a free 1 h Individual booking is Approved and costs price x hours', async () => {
    const res = await post(sam, bookingBody(ids.f2, { start: '09:00' }));
    assert.equal(res.status, 201);
    assert.equal(res.body.booking.status, 'Approved');
    assert.equal(res.body.booking.cost, 12);
    assert.equal(res.body.booking.facilityName, 'Court B');
  });

  it('B08 Team bookings and 3 h bookings need approval (Pending)', async () => {
    const team = await post(sam, bookingBody(ids.f3, { start: '09:00', type: 'Team', teamName: 'Test FC', players: 11 }));
    assert.equal(team.status, 201);
    assert.equal(team.body.booking.status, 'Pending');
    const long = await post(sam, bookingBody(ids.f4, { start: '09:00', duration: 3 }));
    assert.equal(long.body.booking.status, 'Pending');
  });

  it('B09 overlapping an existing booking returns 422 on "start"', async () => {
    const res = await post(lina, bookingBody(ids.f2, { start: '09:00' }));
    assert.equal(res.status, 422);
    assert.match(res.body.fields.start, /overlaps/);
  });

  it('B10 booking into a maintenance block returns 422', async () => {
    const res = await post(sam, bookingBody(ids.f2, { date: day(2), start: '14:00' }));
    assert.equal(res.status, 422);
    assert.match(res.body.fields.start, /maintenance/);
  });

  it('B11 two simultaneous requests for the same slot: exactly one succeeds (unique slot index)', async () => {
    const body = bookingBody(ids.f6, { date: day(14), start: '15:00' });
    const [a, b] = await Promise.all([post(sam, body), post(lina, body)]);
    assert.deepEqual([a.status, b.status].sort(), [201, 422]);
    assert.equal(await Booking.countDocuments({ facility: ids.f6, date: day(14), active: true }), 1);
  });

  /* ----- read, ownership ----- */
  it('B12 a Member sees only their own bookings, a Manager sees all', async () => {
    const mine = await request(app).get('/api/bookings').set(bearer(lina));
    assert.ok(mine.body.bookings.length > 0);
    assert.ok(mine.body.bookings.every((b) => b.email === 'lina@uni.edu'));
    const all = await request(app).get('/api/bookings').set(bearer(manager));
    assert.ok(all.body.bookings.some((b) => b.email === 'student@uni.edu'));
    assert.ok(all.body.bookings.some((b) => b.email === 'lina@uni.edu'));
  });

  it('B13 filters: by status, by search text, invalid status is 422', async () => {
    const pending = await request(app).get('/api/bookings').query({ status: 'Pending' }).set(bearer(manager));
    assert.ok(pending.body.bookings.length >= 3 && pending.body.bookings.every((b) => b.status === 'Pending'));
    const q = await request(app).get('/api/bookings').query({ q: 'falcons' }).set(bearer(manager));
    assert.deepEqual(q.body.bookings.map((b) => b.teamName), ['Falcons FC']);
    assert.equal((await request(app).get('/api/bookings').query({ status: 'Nope' }).set(bearer(manager))).status, 422);
  });

  it('B14 seeded past bookings are completed automatically', async () => {
    const res = await request(app).get('/api/bookings').query({ date: day(-2) }).set(bearer(sam));
    assert.equal(res.body.bookings[0].status, 'Completed');
  });

  it('B15 a Member cannot read, edit, cancel or delete another Member\'s booking: 403', async () => {
    const sams = (await request(app).get('/api/bookings').set(bearer(sam))).body.bookings.find((b) => b.status === 'Pending');
    assert.equal((await request(app).get(`/api/bookings/${sams.id}`).set(bearer(lina))).status, 403);
    assert.equal((await request(app).put(`/api/bookings/${sams.id}`).set(bearer(lina)).send(bookingBody(ids.f1, { email: 'lina@uni.edu' }))).status, 403);
    assert.equal((await request(app).post(`/api/bookings/${sams.id}/cancel`).set(bearer(lina))).status, 403);
    assert.equal((await request(app).delete(`/api/bookings/${sams.id}`).set(bearer(lina))).status, 403);
  });

  /* ----- update ----- */
  it('B16 a Member can change their own Pending booking; it stays Pending', async () => {
    const created = await post(sam, bookingBody(ids.f1, { start: '12:00', duration: 3 }));
    assert.equal(created.body.booking.status, 'Pending');
    const id = created.body.booking.id;
    const res = await request(app).put(`/api/bookings/${id}`).set(bearer(sam)).send(bookingBody(ids.f1, { start: '16:00', duration: 3 }));
    assert.equal(res.status, 200);
    assert.equal(res.body.booking.status, 'Pending');
    assert.equal(res.body.booking.start, '16:00');
    const again = await request(app).get(`/api/bookings/${id}`).set(bearer(sam));
    assert.equal(again.body.booking.start, '16:00');
  });

  it('B17 changing to a conflicting time returns 422; changing an Approved booking returns 409', async () => {
    const pend = (await post(sam, bookingBody(ids.f5, { start: '12:00', duration: 3 }))).body.booking;
    const clash = await request(app).put(`/api/bookings/${pend.id}`).set(bearer(sam)).send(bookingBody(ids.f2, { start: '09:00', duration: 1 }));
    assert.equal(clash.status, 422);
    const approved = (await post(sam, bookingBody(ids.f7, { start: '09:00' }))).body.booking;
    const res = await request(app).put(`/api/bookings/${approved.id}`).set(bearer(sam)).send(bookingBody(ids.f7, { start: '10:00' }));
    assert.equal(res.status, 409);
  });

  /* ----- manager actions ----- */
  it('B18 approve: Member gets 403, guest 401, Manager 200 then 409 on a second attempt', async () => {
    const pend = (await post(sam, bookingBody(ids.f8, { date: day(13), start: '09:00', duration: 3 }))).body.booking;
    assert.equal((await request(app).post(`/api/bookings/${pend.id}/approve`).set(bearer(sam))).status, 403);
    assert.equal((await request(app).post(`/api/bookings/${pend.id}/approve`)).status, 401);
    const ok = await request(app).post(`/api/bookings/${pend.id}/approve`).set(bearer(manager));
    assert.equal(ok.status, 200);
    assert.equal(ok.body.booking.status, 'Approved');
    assert.equal((await request(app).post(`/api/bookings/${pend.id}/approve`).set(bearer(manager))).status, 409);
  });

  it('B19 reject needs a reason (422), then 200 and the reason is stored as plain text', async () => {
    const pend = (await post(sam, bookingBody(ids.f8, { date: day(13), start: '13:00', duration: 3 }))).body.booking;
    const no = await request(app).post(`/api/bookings/${pend.id}/reject`).set(bearer(manager)).send({ reason: '  ' });
    assert.equal(no.status, 422);
    const ok = await request(app).post(`/api/bookings/${pend.id}/reject`).set(bearer(manager)).send({ reason: '<script>alert(1)</script>' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.booking.status, 'Rejected');
    assert.equal(ok.body.booking.reason, '<script>alert(1)</script>');   // the React client renders it as text
    // a rejected booking frees the slot
    assert.equal((await post(sam, bookingBody(ids.f8, { date: day(13), start: '13:00', duration: 1 }))).status, 201);
  });

  /* ----- cancel and delete ----- */
  it('B20 cancel more than 24 h ahead is free; within 24 h costs 50%', async () => {
    const far = (await post(sam, bookingBody(ids.f4, { date: day(20), start: '10:00' }))).body.booking;
    const free = await request(app).post(`/api/bookings/${far.id}/cancel`).set(bearer(sam));
    assert.equal(free.status, 200);
    assert.equal(free.body.booking.status, 'Cancelled');
    assert.equal(free.body.booking.fee, 0);

    const near = (await post(sam, bookingBody(ids.f4, { date: day(21), start: '10:00' }))).body.booking;
    const startMs = slotTimestamp(day(21), 10);               // computed first: the fake clock must not call day()
    try {
      setClock(() => startMs - 5 * 3600 * 1000);              // pretend it is 5 hours before the start
      const late = await request(app).post(`/api/bookings/${near.id}/cancel`).set(bearer(sam));
      assert.equal(late.status, 200);
      assert.equal(late.body.booking.fee, 9);                 // 50% of 18
    } finally { setClock(null); }
  });

  it('B20b a booking that has already started cannot be cancelled (409)', async () => {
    const b = (await post(sam, bookingBody(ids.f4, { date: day(24), start: '10:00' }))).body.booking;
    const startMs = slotTimestamp(day(24), 10);
    try {
      setClock(() => startMs + 60 * 1000);                    // one minute after the start
      assert.equal((await request(app).post(`/api/bookings/${b.id}/cancel`).set(bearer(sam))).status, 409);
    } finally { setClock(null); }
  });

  it('B21 cancelling twice is 409, an unknown id is 404, a malformed id is 422', async () => {
    const b = (await post(sam, bookingBody(ids.f4, { date: day(22), start: '10:00' }))).body.booking;
    await request(app).post(`/api/bookings/${b.id}/cancel`).set(bearer(sam));
    assert.equal((await request(app).post(`/api/bookings/${b.id}/cancel`).set(bearer(sam))).status, 409);
    assert.equal((await request(app).post('/api/bookings/000000000000000000000000/cancel').set(bearer(sam))).status, 404);
    assert.equal((await request(app).post('/api/bookings/abc/cancel').set(bearer(sam))).status, 422);
  });

  it('B22 delete: an active booking is 409, a cancelled one is 204 and then gone', async () => {
    const b = (await post(sam, bookingBody(ids.f4, { date: day(23), start: '10:00' }))).body.booking;
    assert.equal((await request(app).delete(`/api/bookings/${b.id}`).set(bearer(sam))).status, 409);
    await request(app).post(`/api/bookings/${b.id}/cancel`).set(bearer(sam));
    assert.equal((await request(app).delete(`/api/bookings/${b.id}`).set(bearer(sam))).status, 204);
    assert.equal((await request(app).get(`/api/bookings/${b.id}`).set(bearer(sam))).status, 404);
  });

  it('B23 a Pending booking that was never reviewed expires to Rejected', async () => {
    const f = ids.f5;
    const doc = await Booking.create({ facility: f, user: (await request(app).get('/api/auth/me').set(bearer(sam))).body.user.id,
      memberName: 'Sam Student', email: 'student@uni.edu', date: addDays(todayString(), -1), start: '10:00', duration: 1,
      type: 'Individual', status: 'Pending', cost: 15 });
    const res = await request(app).get(`/api/bookings/${doc._id}`).set(bearer(sam));
    assert.equal(res.body.booking.status, 'Rejected');
    assert.match(res.body.booking.reason, /Expired/);
  });

  /* ----- NEW in Assignment 3: recurring weekly bookings ----- */
  it('B24 repeatWeeks books the same slot on consecutive weeks as one series', async () => {
    const res = await post(sam, bookingBody(ids.f7, { date: day(3), start: '19:00', repeatWeeks: 3 }));
    assert.equal(res.status, 201);
    assert.equal(res.body.bookings.length, 3);
    assert.deepEqual(res.body.bookings.map((b) => b.date), [day(3), day(10), day(17)]);
    assert.ok(res.body.seriesId);
    assert.ok(res.body.bookings.every((b) => b.seriesId === res.body.seriesId));
  });

  it('B25 recurring is all or nothing: a free first week is not booked when a later week is taken', async () => {
    const taken = await post(sam, bookingBody(ids.f7, { date: day(26), start: '20:00' }));
    assert.equal(taken.status, 201);
    const count = await Booking.countDocuments();
    const res = await post(lina, bookingBody(ids.f7, { date: day(19), start: '20:00', repeatWeeks: 2 }));   // week 2 = day 26 (taken)
    assert.equal(res.status, 422);
    assert.ok(res.body.fields.repeatWeeks);
    assert.equal(res.body.occurrences[0].week, 2);
    assert.match(res.body.occurrences[0].error, /overlaps/);
    assert.equal(await Booking.countDocuments(), count);                  // nothing was created, not even week 1
  });

  it('B26 a week beyond the 30-day window or already taken rejects the whole series', async () => {
    const count = await Booking.countDocuments();
    const res = await post(lina, bookingBody(ids.f6, { date: day(24), start: '09:00', repeatWeeks: 2 }));   // week 2 = day 31
    assert.equal(res.status, 422);
    assert.ok(res.body.fields.repeatWeeks);
    assert.equal(res.body.occurrences.length, 1);
    assert.equal(res.body.occurrences[0].week, 2);
    assert.equal(await Booking.countDocuments(), count);
    const bad = await post(lina, bookingBody(ids.f6, { repeatWeeks: 9 }));
    assert.equal(bad.status, 422);
    assert.ok(bad.body.fields.repeatWeeks);
  });

  it('B27 cancelling with series:true cancels every upcoming booking of the series', async () => {
    const created = await post(sam, bookingBody(ids.f1, { date: day(5), start: '19:00', repeatWeeks: 3 }));
    assert.equal(created.status, 201);
    const first = created.body.bookings[0];
    const one = await request(app).post(`/api/bookings/${first.id}/cancel`).set(bearer(sam)).send({});
    assert.equal(one.body.bookings.length, 1);
    const rest = await request(app).post(`/api/bookings/${created.body.bookings[1].id}/cancel`).set(bearer(sam)).send({ series: true });
    assert.equal(rest.status, 200);
    assert.equal(rest.body.bookings.length, 2);
    assert.ok(rest.body.bookings.every((b) => b.status === 'Cancelled'));
  });
});
