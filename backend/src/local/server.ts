/**
 * LOCAL DEVELOPMENT SERVER. Runs the real Lambda handlers behind a tiny Node HTTP server that
 * mimics API Gateway HTTP API (payload v2). Not deployed.
 *
 *   STORAGE_MODE=memory (default here) → JSON file in backend/.local-data/
 *   STORAGE_MODE=dynamodb + REQUESTS_TABLE + CLAIMS_TABLE + DYNAMODB_ENDPOINT → DynamoDB Local or AWS
 *
 * DEV ONLY identity: send header `x-dev-user: <sub>[,group...]`, e.g. `x-dev-user: vol-1,volunteers`.
 * Enabled here via LWM_DEV_AUTH=true; getCaller() ignores it inside Lambda. Replaced by Cognito (Phase 3.2).
 */
import { createServer, type IncomingMessage } from 'node:http';
import type { HttpEvent, HttpResult } from '../lib/http.js';

process.env.STORAGE_MODE ??= 'memory';
process.env.LWM_DEV_AUTH ??= 'true';

type Handler = (event: HttpEvent) => Promise<HttpResult>;

const { handler: createReport } = await import('../handlers/createReport.js');
const { handler: listRequests } = await import('../handlers/listRequests.js');
const { handler: health } = await import('../handlers/health.js');
const { handler: claimRequest } = await import('../handlers/claimRequest.js');
const { handler: deliverRequest } = await import('../handlers/deliverRequest.js');
const { handler: volunteers } = await import('../handlers/volunteers.js');
const { handler: manageRequest } = await import('../handlers/manageRequest.js');
const { handler: stock } = await import('../handlers/stock.js');
const { handler: voice } = await import('../handlers/voice.js');
const { handler: coordinatorVolunteers } = await import('../handlers/coordinatorVolunteers.js');

/** Same route keys as infra/template.yaml. `{param}` segments become pathParameters. */
const routes: Array<[string, Handler]> = [
  ['POST /reports', createReport],
  ['GET /requests', listRequests],
  // Same handler; in AWS this route has the Cognito JWT authorizer, so callers get exact locations.
  ['GET /volunteer/requests', listRequests],
  ['GET /volunteers/me', volunteers],
  ['PUT /volunteers/me', volunteers],
  ['POST /requests/{id}/claim', claimRequest],
  ['POST /requests/{id}/deliver', deliverRequest],
  ['POST /requests/{id}/release', manageRequest],
  ['POST /requests/{id}/close', manageRequest],
  ['POST /voice/upload', voice],
  ['POST /voice/transcribe', voice],
  ['GET /voice/transcribe/{id}', voice],
  ['GET /stock', stock],
  ['PUT /stock', stock],
  ['POST /stock/adjust', stock],
  ['GET /coordinator/volunteers', coordinatorVolunteers],
  ['POST /coordinator/volunteers/{sub}/verify', coordinatorVolunteers],
  ['POST /coordinator/volunteers/{sub}/unverify', coordinatorVolunteers],
  ['GET /health', health],
];

function matchRoute(method: string, path: string): { handler: Handler; routeKey: string; params: Record<string, string> } | null {
  for (const [key, handler] of routes) {
    const [m, pattern] = key.split(' ') as [string, string];
    if (m !== method) continue;
    const names: string[] = [];
    const re = new RegExp('^' + pattern.replace(/\{(\w+)\}/g, (_, n: string) => (names.push(n), '([^/]+)')) + '$');
    const hit = re.exec(path);
    if (hit) return { handler, routeKey: key, params: Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(hit[i + 1]!)])) };
  }
  return null;
}

const PORT = Number(process.env.PORT ?? 3001);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN ?? '*';

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function toEvent(req: IncomingMessage, body: string): HttpEvent {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => (query[k] = v));
  const method = req.method ?? 'GET';
  return {
    version: '2.0',
    routeKey: `${method} ${url.pathname}`,
    rawPath: url.pathname,
    rawQueryString: url.search.slice(1),
    headers: Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : (v ?? '')])),
    queryStringParameters: Object.keys(query).length ? query : undefined,
    body: body || undefined,
    isBase64Encoded: false,
    requestContext: {
      http: { method, path: url.pathname, protocol: 'HTTP/1.1', sourceIp: req.socket.remoteAddress ?? '', userAgent: req.headers['user-agent'] ?? '' },
      requestId: crypto.randomUUID(),
      routeKey: `${method} ${url.pathname}`,
      stage: '$default',
      time: new Date().toISOString(),
      timeEpoch: Date.now(),
      accountId: 'local',
      apiId: 'local',
      domainName: 'localhost',
      domainPrefix: 'localhost',
    },
  } as HttpEvent;
}

const server = createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', ALLOWED_ORIGIN);
  res.setHeader('access-control-allow-headers', 'content-type,authorization,x-dev-user');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,OPTIONS');
  if (req.method === 'OPTIONS') return void res.writeHead(204).end();

  const event = toEvent(req, await readBody(req));
  const route = matchRoute(event.requestContext.http.method, event.rawPath);
  if (!route) return void res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Not found' }));
  const handler = route.handler;
  event.routeKey = route.routeKey;
  event.pathParameters = Object.keys(route.params).length ? route.params : undefined;

  const started = Date.now();
  const result = await handler(event);
  res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>);
  res.end(result.body ?? '');
  console.log(`${event.routeKey} → ${result.statusCode} (${Date.now() - started} ms)`);
});

server.listen(PORT, () => {
  console.log(`Last Warm Mile local API on http://localhost:${PORT} (storage: ${process.env.STORAGE_MODE})`);
});
