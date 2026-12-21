import { HttpError } from '../utils/errors.js';
import { IS_PROD } from '../config.js';

/* A request that has a body must be JSON (415 otherwise). Bodyless actions (approve, cancel) are fine. */
export function requireJson(req, _res, next) {
  const hasBody = Number(req.headers['content-length'] || 0) > 0 || req.headers['transfer-encoding'];
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && hasBody && !req.is('application/json')) {
    throw new HttpError(415, 'Content-Type must be application/json.');
  }
  next();
}

/* A JSON body must be an object (not an array or a string) */
export function bodyObject(req) {
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'The request body must be a JSON object.');
  return b;
}

export function notFoundHandler(req, _res, next) {
  next(new HttpError(404, `No route for ${req.method} ${req.path}.`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, fields: err.fields, ...err.extra });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.', fields: {} });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'The request body is too large.', fields: {} });
  if (err.name === 'ValidationError') {   // a Mongoose schema rule failed (last line of defence)
    const fields = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
    return res.status(422).json({ error: 'Please fix the errors in the form.', fields });
  }
  console.error('[sfb]', err);
  res.status(500).json({ error: 'Server error. Please try again later.', fields: {}, ...(IS_PROD ? {} : { detail: err.message }) });
}
