import { z } from "zod";

const eventCode = z.string().trim().min(1).max(100);
const nonEmptyText = z.string().trim().min(1).max(500);
const eventDate = z.iso.datetime({ offset: true }).transform((value) => new Date(value));
const paise = z.number().int().min(0).max(2_147_483_647);
const positiveSeats = z.number().int().min(1).max(2_147_483_647);

export const createEventSchema = z.object({
  eventCode,
  name: nonEmptyText,
  venue: nonEmptyText,
  category: nonEmptyText,
  startsAt: eventDate,
  ticketPricePaise: paise,
  totalSeats: positiveSeats,
}).strict();

export const updateEventSchema = z.object({
  eventCode: eventCode.optional(),
  name: nonEmptyText.optional(),
  venue: nonEmptyText.optional(),
  category: nonEmptyText.optional(),
  startsAt: eventDate.optional(),
  ticketPricePaise: paise.optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

export const addSeatsSchema = z.object({
  seats: z.number().int().min(1).max(2_147_483_647),
}).strict();

const queryPaise = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(0).max(2_147_483_647));

const pageNumber = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(2_147_483_647));

const pageSize = z.string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1).max(100));

export const eventSearchSchema = z.object({
  name: z.string().trim().min(1).optional(),
  venue: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  startDate: eventDate.optional(),
  endDate: eventDate.optional(),
  minPricePaise: queryPaise.optional(),
  maxPricePaise: queryPaise.optional(),
  page: pageNumber.optional(),
  pageSize: pageSize.optional(),
}).strict().refine((filters) => {
  if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
    return false;
  }
  if (
    filters.minPricePaise !== undefined &&
    filters.maxPricePaise !== undefined &&
    filters.minPricePaise > filters.maxPricePaise
  ) {
    return false;
  }
  return true;
});

export const eventPaginationSchema = z.object({
  page: pageNumber.optional(),
  pageSize: pageSize.optional(),
}).strict();

export const eventIdSchema = z.uuid();

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type AddSeatsInput = z.infer<typeof addSeatsSchema>;
export type EventSearchInput = z.infer<typeof eventSearchSchema>;
export type EventPaginationInput = z.infer<typeof eventPaginationSchema>;
