import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "../../errors/app-error.js";
import {
  bookingIdSchema,
  bookingListQuerySchema,
  createBookingSchema,
} from "./bookings.schema.js";
import { bookingsService } from "./bookings.service.js";

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "The request contains invalid booking data.");
  }
  return result.data;
}

function authenticatedUserId(request: Request): string {
  if (!request.auth) {
    throw new AppError(401, "UNAUTHENTICATED", "Authentication is required.");
  }
  return request.auth.userId;
}

export const bookingsController = {
  async create(request: Request, response: Response): Promise<void> {
    const userId = authenticatedUserId(request);
    const eventId = parse(bookingIdSchema, request.params.id);
    const input = parse(createBookingSchema, request.body);
    response.status(201).json(await bookingsService.create(userId, eventId, input));
  },

  async listMine(request: Request, response: Response): Promise<void> {
    const userId = authenticatedUserId(request);
    const query = parse(bookingListQuerySchema, request.query);
    response.status(200).json(await bookingsService.listForUser(userId, query));
  },

  async cancel(request: Request, response: Response): Promise<void> {
    const userId = authenticatedUserId(request);
    const bookingId = parse(bookingIdSchema, request.params.id);
    response.status(200).json(await bookingsService.cancel(userId, bookingId));
  },
};
