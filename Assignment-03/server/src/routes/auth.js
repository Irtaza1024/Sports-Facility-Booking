import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { JWT_SECRET, JWT_EXPIRES_IN, BCRYPT_ROUNDS } from '../config.js';
import { authenticate } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { bodyObject } from '../middleware/common.js';
import { invalid, HttpError, unauthorized } from '../utils/errors.js';
import { str, validEmail, NAME_PATTERN } from '../utils/validate.js';

const router = Router();

const signToken = (user) => jwt.sign({ role: user.role }, JWT_SECRET, { subject: String(user._id), expiresIn: JWT_EXPIRES_IN, algorithm: 'HS256' });

/* Compared when the email is unknown, so a wrong email and a wrong password take the same time */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

/* POST /api/auth/register  { name, email, password }  -> 201 { token, user }. Always creates a Member. */
router.post('/register', authLimiter, async (req, res) => {
  const body = bodyObject(req);
  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const errors = {};
  if (!name) errors.name = 'This field is required.';
  else if (!NAME_PATTERN.test(name)) errors.name = '2 to 40 letters, spaces, apostrophes or hyphens.';
  if (!email) errors.email = 'This field is required.';
  else if (!validEmail(email)) errors.email = 'Enter a valid email address.';
  if (password.length < 8 || password.length > 72) errors.password = 'Use 8 to 72 characters.';
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.password = 'Use at least one letter and one number.';
  if (Object.keys(errors).length) throw invalid(errors);

  if (await User.exists({ email })) throw new HttpError(409, 'An account with this email already exists.', { email: 'This email is already registered.' });
  let user;
  try {
    user = await User.create({ name, email, role: 'Member', passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS) });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'An account with this email already exists.', { email: 'This email is already registered.' });
    throw err;
  }
  res.status(201).json({ token: signToken(user), user });
});

/* POST /api/auth/login  { email, password }  -> 200 { token, user } */
router.post('/login', authLimiter, async (req, res) => {
  const body = bodyObject(req);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const errors = {};
  if (!validEmail(email)) errors.email = 'Enter a valid email address.';
  if (!password) errors.password = 'This field is required.';
  if (Object.keys(errors).length) throw invalid(errors);

  const user = await User.findOne({ email }).select('+passwordHash');
  const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Incorrect email or password.');
  res.json({ token: signToken(user), user });
});

/* GET /api/auth/me -> 200 { user } (401 for guests or expired tokens) */
router.get('/me', authenticate, (req, res) => res.json({ user: req.user }));

export default router;
