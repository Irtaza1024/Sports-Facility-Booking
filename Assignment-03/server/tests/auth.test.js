import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { app, request, setupDb, teardownDb, loginMember, bearer, PASSWORDS } from './helpers.js';
import User from '../src/models/User.js';

describe('Authentication', () => {
  before(() => setupDb('sfb_test_auth'));
  after(teardownDb);

  it('A01 register creates a Member and returns a token (no password data)', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'New Person', email: 'New.Person@Uni.edu', password: 'Passw0rdX' });
    assert.equal(res.status, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'Member');
    assert.equal(res.body.user.email, 'new.person@uni.edu');     // stored lower-case
    assert.ok(!JSON.stringify(res.body).includes('passwordHash'));
  });

  it('A02 register with invalid data returns 422 with field errors', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'X', email: 'abc', password: 'short' });
    assert.equal(res.status, 422);
    assert.deepEqual(Object.keys(res.body.fields).sort(), ['email', 'name', 'password']);
  });

  it('A03 duplicate email returns 409', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Sam Again', email: 'student@uni.edu', password: 'Passw0rdX' });
    assert.equal(res.status, 409);
  });

  it('A04 a client cannot make itself a Manager at registration', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Sneaky Person', email: 'sneaky@uni.edu', password: 'Passw0rdX', role: 'Manager' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'Member');
  });

  it('A05 passwords are stored as bcrypt hashes', async () => {
    const u = await User.findOne({ email: 'student@uni.edu' }).select('+passwordHash');
    assert.match(u.passwordHash, /^\$2[aby]\$/);
    assert.notEqual(u.passwordHash, PASSWORDS.member);
  });

  it('A06 login works; wrong password and unknown email give the same 401', async () => {
    const ok = await request(app).post('/api/auth/login').send({ email: 'student@uni.edu', password: PASSWORDS.member });
    assert.equal(ok.status, 200);
    const bad = await request(app).post('/api/auth/login').send({ email: 'student@uni.edu', password: 'wrong-password1' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@uni.edu', password: 'wrong-password1' });
    assert.equal(bad.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(bad.body.error, unknown.body.error);
  });

  it('A07 login with missing fields returns 422', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'abc' });
    assert.equal(res.status, 422);
  });

  it('A08 login with an object instead of a string is rejected (NoSQL injection attempt)', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: { $ne: '' }, password: { $ne: '' } });
    assert.equal(res.status, 422);
  });

  it('A09 GET /me needs a valid token: guest 401, garbage 401, wrong secret 401, expired 401, valid 200', async () => {
    assert.equal((await request(app).get('/api/auth/me')).status, 401);
    assert.equal((await request(app).get('/api/auth/me').set(bearer('garbage'))).status, 401);
    const user = await User.findOne({ email: 'student@uni.edu' });
    const forged = jwt.sign({ role: 'Manager' }, 'some-other-secret', { subject: String(user._id) });
    assert.equal((await request(app).get('/api/auth/me').set(bearer(forged))).status, 401);
    const expired = jwt.sign({ role: 'Member' }, 'test-only-secret', { subject: String(user._id), expiresIn: -10 });
    assert.equal((await request(app).get('/api/auth/me').set(bearer(expired))).status, 401);
    const me = await request(app).get('/api/auth/me').set(bearer(await loginMember()));
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'student@uni.edu');
  });

  it('A10 the role in the token is not trusted: a Member token claiming Manager stays a Member', async () => {
    const user = await User.findOne({ email: 'student@uni.edu' });
    const token = jwt.sign({ role: 'Manager' }, 'test-only-secret', { subject: String(user._id), expiresIn: '5m' });
    const res = await request(app).get('/api/maintenance').set(bearer(token));
    assert.equal(res.status, 403);
  });
});
