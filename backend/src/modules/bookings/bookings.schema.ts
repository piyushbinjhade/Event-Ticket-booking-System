import { z } from "zod";

export const createBookingSchema = z.object({
  tickets: z.number().int().min(1).max(2_147_483_647),
}).strict();

export const bookingIdSchema = z.uuid();

const pageNumber = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(2_147_483_647));

const pageSize = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(100));

export const bookingListQuerySchema = z.object({
  page: pageNumber.optional(),
  pageSize: pageSize.optional(),
}).strict();

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type BookingListQuery = z.infer<typeof bookingListQuerySchema>;
