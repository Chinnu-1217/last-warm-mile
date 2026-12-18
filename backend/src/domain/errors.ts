/** Domain errors thrown by services/repositories; handlers map them to HTTP status codes. */
export class NotFoundError extends Error {}
/** State conflict, e.g. the request is no longer OPEN (another volunteer claimed it first). */
export class ConflictError extends Error {}
/** Caller is authenticated but not allowed, e.g. delivering a request claimed by someone else. */
export class ForbiddenError extends Error {}
