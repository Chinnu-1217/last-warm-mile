import { z } from 'zod';
import { REQUEST_STATUSES } from './types.js';

export const MAX_REPORT_LENGTH = 1000;

export const createReportSchema = z.object({
  text: z
    .string()
    .trim()
    .min(5, 'Report text must be at least 5 characters')
    .max(MAX_REPORT_LENGTH, `Report text must be at most ${MAX_REPORT_LENGTH} characters`),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  /** Optional override when the reporter corrects the people count in the UI. */
  people: z.number().int().min(1).max(50).optional(),
});
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const listRequestsQuerySchema = z.object({
  status: z.enum(REQUEST_STATUSES).default('OPEN'),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lon: z.coerce.number().min(-180).max(180).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type ListRequestsQuery = z.infer<typeof listRequestsQuerySchema>;

/** Turns a ZodError into a short list of "field: message" strings for API responses. */
export function formatZodError(error: z.ZodError): string[] {
  return error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
}
