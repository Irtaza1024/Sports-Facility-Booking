/* Central configuration. Secrets come from environment variables (see .env.example), never from the code. */
import 'dotenv/config';

const env = process.env;

export const NODE_ENV = env.NODE_ENV || 'development';
export const IS_TEST = NODE_ENV === 'test';
export const IS_PROD = NODE_ENV === 'production';

export const PORT = Number(env.PORT) || 5000;
export const MONGODB_URI = env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sports_facility_booking';
export const CLIENT_ORIGIN = env.CLIENT_ORIGIN || 'http://localhost:5173';
export const APP_TZ = env.APP_TZ || 'Asia/Karachi';

/* The token secret is mandatory: refusing to start is safer than running with a guessable default. */
export const JWT_SECRET = env.JWT_SECRET || (IS_TEST ? 'test-only-secret' : '');
if (!JWT_SECRET) {
  throw new Error('JWT_SECRET is not set. Copy .env.example to .env and set a long random value.');
}
export const JWT_EXPIRES_IN = env.JWT_EXPIRES_IN || '2h';
export const BCRYPT_ROUNDS = Number(env.BCRYPT_ROUNDS) || (IS_TEST ? 4 : 12);

/* Booking rules (same values as Assignment 2) */
export const OPEN_HOUR = 8;            // opening hours 08:00 to 22:00
export const CLOSE_HOUR = 22;
export const MAX_DURATION = 3;         // longest booking (hours)
export const APPROVAL_OVER_HOURS = 2;  // longer than this needs manager approval
export const MAX_DAYS_AHEAD = 30;
export const MAX_REPEAT = 4;           // NEW in Assignment 3: weekly recurring bookings (occurrences)
export const FREE_CANCEL_HOURS = 24;
export const LATE_CANCEL_FEE = 0.5;    // 50 percent of the cost
