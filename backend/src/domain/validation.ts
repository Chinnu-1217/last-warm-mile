import { z } from 'zod';
import { CLOSE_REASONS, REQUEST_STATUSES } from './types.js';

export const MAX_REPORT_LENGTH = 1000;

export const createReportSchema = z
  .object({
  text: z
    .string()
    .trim()
    .min(5, 'Report text must be at least 5 characters')
    .max(MAX_REPORT_LENGTH, `Report text must be at most ${MAX_REPORT_LENGTH} characters`),
  /** Optional: without coordinates the place mentioned in the text is geocoded (Phase 2.2). */
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  /** Optional override when the reporter corrects the people count in the UI. */
  people: z.number().int().min(1).max(50).optional(),
  })
  .refine((v) => (v.lat === undefined) === (v.lon === undefined), { message: 'lat and lon must be given together', path: ['lat'] });
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const listRequestsQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).default('OPEN'),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** "1" → only requests claimed by the signed-in volunteer (needs auth). */
  mine: z.enum(['1', 'true']).optional(),
});

export const volunteerProfileSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60, 'Name must be at most 60 characters'),
  active: z.boolean().default(true),
});

export const deliverSchema = z
  .object({ note: z.string().trim().max(300, 'Note must be at most 300 characters').optional() })
  .default({});
export type ListRequestsQuery = z.infer<typeof listRequestsQuerySchema>;

/** Turns a ZodError into a short list of "field: message" strings for API responses. */
export function formatZodError(error: z.ZodError): string[] {
  return error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
}

/** POST /requests/{id}/close (coordinators). */
export const closeSchema = z
  .object({
    reason: z.enum(CLOSE_REASONS),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

/** Collection point names: what coordinators call the place ("Assi Ghat NGO office"). No markup characters. */
const collectionPoint = z.string().trim().min(2).max(60).regex(/^[\p{L}\p{N} .,'()&/-]+$/u, 'Use letters, numbers and simple punctuation');
const stockItem = z.enum(['blanket', 'food', 'medicine', 'clothing']);

/** PUT /stock (coordinators). expected_version 0 = new entry. */
export const setStockSchema = z
  .object({
    collection_point: collectionPoint,
    item: stockItem,
    quantity: z.number().int().min(0).max(100_000),
    expected_version: z.number().int().min(0),
  })
  .strict();

/** POST /stock/adjust. Volunteers: only negative deltas down to -50 (taking items); coordinators: ±10 000. */
export const adjustStockSchema = z
  .object({
    collection_point: collectionPoint,
    item: stockItem,
    delta: z.number().int().min(-10_000).max(10_000).refine((d) => d !== 0, 'delta must not be 0'),
  })
  .strict();

/** POST /voice/upload: which audio type the browser recorded. */
export const voiceUploadSchema = z.object({ type: z.enum(['audio/webm', 'audio/ogg', 'audio/mp4']) }).strict();
/** POST /voice/transcribe */
export const voiceTranscribeSchema = z.object({ id: z.string().uuid() }).strict();
