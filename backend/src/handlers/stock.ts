import { adjustStockSchema, formatZodError, setStockSchema } from '../domain/validation.js';
import { isCoordinator, isVerifiedVolunteer, requireCaller } from '../lib/auth.js';
import { getStockRepository } from '../lib/config.js';
import { HttpError, json, parseJsonBody, withErrors, type HttpEvent } from '../lib/http.js';
import { StockConflictError, type StockRepository } from '../repositories/stockRepository.js';

/** Largest amount a volunteer may take in one go (keeps a mistaken or hostile tap from emptying a point). */
export const VOLUNTEER_MAX_TAKE = 50;

interface Deps {
  stock: StockRepository;
  now?: () => Date;
}

/**
 * GET  /stock          verified volunteers + coordinators → { stock: StockEntry[] }
 * PUT  /stock          coordinators: {collection_point, item, quantity, expected_version} (0 = new)
 * POST /stock/adjust   {collection_point, item, delta}; volunteers may only take (−1 … −50), coordinators ±10 000
 * 409 on a lost-update race or when stock would go below 0; the body includes `current` so the UI can refresh.
 */
export function makeStockHandler(getDeps: () => Deps) {
  return withErrors(async (event: HttpEvent) => {
    const caller = requireCaller(event);
    if (!isVerifiedVolunteer(caller)) throw new HttpError(403, 'Only verified volunteers and coordinators can see stock');
    const deps = getDeps();
    const at = (deps.now ?? (() => new Date()))().toISOString();
    const method = event.requestContext.http.method;
    const path = event.rawPath ?? '';

    try {
      if (method === 'GET') {
        const stock = await deps.stock.list();
        stock.sort((a, b) => a.collection_point.localeCompare(b.collection_point) || a.item.localeCompare(b.item));
        return json(200, { stock });
      }
      if (method === 'PUT' && !path.endsWith('/adjust')) {
        if (!isCoordinator(caller)) throw new HttpError(403, 'Only coordinators can set stock');
        const parsed = setStockSchema.safeParse(parseJsonBody(event));
        if (!parsed.success) throw new HttpError(400, 'Invalid stock', formatZodError(parsed.error));
        const { collection_point, item, quantity, expected_version } = parsed.data;
        const entry = await deps.stock.set(collection_point, item, quantity, expected_version, caller.sub, at);
        console.log(JSON.stringify({ msg: 'stock set', collection_point, item, quantity, by: caller.sub }));
        return json(200, { entry });
      }
      if (method === 'POST' && path.endsWith('/adjust')) {
        const parsed = adjustStockSchema.safeParse(parseJsonBody(event));
        if (!parsed.success) throw new HttpError(400, 'Invalid adjustment', formatZodError(parsed.error));
        const { collection_point, item, delta } = parsed.data;
        if (!isCoordinator(caller) && (delta > 0 || delta < -VOLUNTEER_MAX_TAKE)) {
          throw new HttpError(403, `Volunteers can only record taking 1–${VOLUNTEER_MAX_TAKE} items; ask a coordinator to add stock`);
        }
        const entry = await deps.stock.adjust(collection_point, item, delta, caller.sub, at);
        console.log(JSON.stringify({ msg: 'stock adjusted', collection_point, item, delta, by: caller.sub }));
        return json(200, { entry });
      }
    } catch (err) {
      if (err instanceof StockConflictError) return json(409, { error: err.message, current: err.current });
      throw err;
    }
    throw new HttpError(404, 'Not found');
  });
}

export const handler = makeStockHandler(() => ({ stock: getStockRepository() }));
