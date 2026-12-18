/**
 * LOCAL DEVELOPMENT SERVER. Runs the real Lambda handlers behind a tiny Node HTTP server that
 * mimics API Gateway HTTP API (payload v2). Not deployed.
 *
 *   STORAGE_MODE=memory (default here) → JSON file in backend/.local-data/
 *   STORAGE_MODE=dynamodb + REQUESTS_TABLE + DYNAMODB_ENDPOINT → DynamoDB Local or AWS
 */
import { createServer, type IncomingMessage } from 'node:http';
import type { HttpEvent, HttpResult } from '../lib/http.js';

process.env.STORAGE_MODE ??= 'memory';

type Handler = (event: HttpEvent) => Promise<HttpResult>;

const { handler: createReport } = await import('../handlers/createReport.js');
const { handler: listRequests } = await import('../handlers/listRequests.js');
const { handler: health } = await import('../handlers/health.js');

const routes: Record<string, Handler> = {
  'POST /reports': createReport,
  'GET /requests': listRequests,
  'GET /health': health,
};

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
  res.setHeader('access-control-allow-headers', 'content-type,authorization');
  res.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return void res.writeHead(204).end();

  const event = toEvent(req, await readBody(req));
  const handler = routes[event.routeKey];
  if (!handler) return void res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Not found' }));

  const started = Date.now();
  const result = await handler(event);
  res.writeHead(result.statusCode ?? 200, result.headers as Record<string, string>);
  res.end(result.body ?? '');
  console.log(`${event.routeKey} → ${result.statusCode} (${Date.now() - started} ms)`);
});

server.listen(PORT, () => {
  console.log(`Last Warm Mile local API on http://localhost:${PORT} (storage: ${process.env.STORAGE_MODE})`);
});
