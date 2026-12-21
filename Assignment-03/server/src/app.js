import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { CLIENT_ORIGIN, IS_PROD } from './config.js';
import { requireJson, notFoundHandler, errorHandler } from './middleware/common.js';
import authRoutes from './routes/auth.js';
import facilityRoutes from './routes/facilities.js';
import bookingRoutes from './routes/bookings.js';
import maintenanceRoutes from './routes/maintenance.js';
import summaryRoutes from './routes/summary.js';
import { OPEN_HOUR, CLOSE_HOUR, MAX_DURATION, MAX_DAYS_AHEAD, APPROVAL_OVER_HOURS, MAX_REPEAT } from './config.js';
import { todayString } from './utils/time.js';

export function createApp() {
  const app = express();
  if (IS_PROD) app.set('trust proxy', 1);            // correct client IP behind a host's proxy (rate limiting)
  app.use(helmet());                                  // security headers
  app.use(cors({ origin: CLIENT_ORIGIN, methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'] }));
  app.use(express.json({ limit: '20kb' }));
  app.use(requireJson);

  /* GET /api -> a small index of the API, and GET /api/config -> the rules the browser needs (server clock is authoritative) */
  app.get('/api', (_req, res) => res.json({
    name: 'Sports Facility Booking API', version: '3.0.0',
    docs: 'See README.md section "API reference".',
    endpoints: [
      'POST /api/auth/register', 'POST /api/auth/login', 'GET /api/auth/me', 'GET /api/config',
      'GET /api/facilities', 'GET /api/facilities/:id/availability',
      'GET|POST /api/bookings', 'GET|PUT|DELETE /api/bookings/:id',
      'POST /api/bookings/:id/cancel|approve|reject',
      'GET|POST /api/maintenance', 'DELETE /api/maintenance/:id', 'GET /api/summary',
    ],
  }));
  app.get('/api/config', (_req, res) => res.json({
    today: todayString(), openHour: OPEN_HOUR, closeHour: CLOSE_HOUR, maxDuration: MAX_DURATION,
    maxDaysAhead: MAX_DAYS_AHEAD, approvalOverHours: APPROVAL_OVER_HOURS, maxRepeatWeeks: MAX_REPEAT,
  }));

  app.use('/api/auth', authRoutes);
  app.use('/api/facilities', facilityRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/maintenance', maintenanceRoutes);
  app.use('/api/summary', summaryRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
