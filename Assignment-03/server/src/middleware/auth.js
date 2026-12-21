import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { JWT_SECRET } from '../config.js';
import { unauthorized, forbidden } from '../utils/errors.js';

/* Reads "Authorization: Bearer <token>", verifies it and loads the user from the database,
   so a deleted user or a changed role takes effect immediately. Guests get 401. */
export async function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw unauthorized();
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.');
  }
  const user = await User.findById(payload.sub);
  if (!user) throw unauthorized('Your session is no longer valid. Please sign in again.');
  req.user = user;
  next();
}

/* Use after authenticate(): 403 when the role is wrong */
export const requireRole = (role) => (req, _res, next) => {
  if (req.user.role !== role) throw forbidden(`Only a ${role.toLowerCase()} can do this.`);
  next();
};
