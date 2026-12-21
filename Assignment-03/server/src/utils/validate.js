/* Small input helpers. Every value from the request is untrusted: only real strings and numbers pass. */
import mongoose from 'mongoose';

export const NAME_PATTERN = /^[A-Za-z .'\-]{2,40}$/;
export const TEAM_PATTERN = /^[A-Za-z0-9 .'\-]{2,40}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const str = (v) => (typeof v === 'string' ? v.trim() : '');
export const isObjectId = (v) => typeof v === 'string' && mongoose.isValidObjectId(v) && /^[a-f\d]{24}$/i.test(v);

/* Integer from a number or a numeric string; null when it is anything else */
export function toInt(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return parseInt(v, 10);
  return null;
}

export const validEmail = (e) => typeof e === 'string' && e.length <= 254 && EMAIL_PATTERN.test(e);

/* Escape user text before it is used inside a RegExp (search boxes) */
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
