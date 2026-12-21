/* One error type for every expected failure. The error handler turns it into JSON with the right status. */
export class HttpError extends Error {
  constructor(status, message, fields = {}, extra = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.extra = extra;
  }
}
export const badRequest = (m, f, e) => new HttpError(400, m, f, e);
export const unauthorized = (m = 'Please sign in.') => new HttpError(401, m);
export const forbidden = (m = 'You are not allowed to do this.') => new HttpError(403, m);
export const notFound = (m = 'Not found.') => new HttpError(404, m);
export const conflict = (m, f, e) => new HttpError(409, m, f, e);
export const invalid = (fields, m = 'Please fix the errors in the form.', extra = {}) => new HttpError(422, m, fields, extra);
