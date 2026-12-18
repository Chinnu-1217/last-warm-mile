import { json, withErrors } from '../lib/http.js';

export const handler = withErrors(async () => json(200, { ok: true, service: 'last-warm-mile-api', time: new Date().toISOString() }));
