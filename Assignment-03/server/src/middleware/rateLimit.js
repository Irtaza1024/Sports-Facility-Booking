import { rateLimit } from 'express-rate-limit';
import { IS_TEST } from '../config.js';

/* Slows down password guessing: 10 attempts per minute per IP on sign-in and registration */
export const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => IS_TEST,
  message: { error: 'Too many attempts. Wait a minute and try again.', fields: {} },
});
