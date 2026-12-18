import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';

export type HttpEvent = APIGatewayProxyEventV2;
export type HttpResult = APIGatewayProxyStructuredResultV2;

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: string[],
  ) {
    super(message);
  }
}

export function json(statusCode: number, body: unknown): HttpResult {
  // CORS headers are added by API Gateway (infra/template.yaml) and by the local server.
  return {
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    body: JSON.stringify(body),
  };
}

export function parseJsonBody(event: HttpEvent): unknown {
  if (!event.body) throw new HttpError(400, 'Request body is required');
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  if (raw.length > 16_384) throw new HttpError(413, 'Request body too large');
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON');
  }
}

/** Validates a `{id}` path parameter (UUIDs and simple ids only). */
export function pathId(event: HttpEvent): string {
  const id = event.pathParameters?.id;
  if (!id || !/^[\w-]{1,64}$/.test(id)) throw new HttpError(400, 'Invalid request id');
  return id;
}

/** Wraps a handler so thrown HttpErrors become JSON errors and anything else becomes a logged 500. */
export function withErrors(fn: (event: HttpEvent) => Promise<HttpResult>): (event: HttpEvent) => Promise<HttpResult> {
  return async (event) => {
    try {
      return await fn(event);
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.statusCode, { error: err.message, ...(err.details ? { details: err.details } : {}) });
      }
      if (err instanceof NotFoundError) return json(404, { error: 'Request not found' });
      if (err instanceof ConflictError) return json(409, { error: err.message });
      if (err instanceof ForbiddenError) return json(403, { error: err.message });
      console.error(JSON.stringify({ msg: 'unhandled error', path: event.rawPath, error: err instanceof Error ? err.stack : String(err) }));
      return json(500, { error: 'Internal server error' });
    }
  };
}
