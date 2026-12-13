import { AppError } from "../../errors/app-error.js";
import { bookingsRepository } from "./bookings.repository.js";
import type { BookingListQuery, CreateBookingInput } from "./bookings.schema.js";

const pageDefault = 1;
const pageSizeDefault = 100;

function eventNotFound(): AppError {
  return new AppError(404, "EVENT_NOT_FOUND", "Event not found.");
}

export const bookingsService = {
  async create(userId: string, eventId: string, input: CreateBookingInput) {
    const result = await bookingsRepository.createAtomically(userId, eventId, input.tickets);
    if (result.kind === "missing") throw eventNotFound();
    if (result.kind === "event-started") {
      throw new AppError(409, "EVENT_ALREADY_STARTED", "Tickets cannot be booked after the event has started.");
    }
    if (result.kind === "insufficient-seats") {
      throw new AppError(409, "INSUFFICIENT_SEATS", "There are not enough available seats for this booking.");
    }
    return { booking: result.booking };
  },

  async listForUser(userId: string, query: BookingListQuery) {
    const page = query.page ?? pageDefault;
    const pageSize = query.pageSize ?? pageSizeDefault;
    const [bookings, totalItems] = await Promise.all([
      bookingsRepository.listForUser(userId, (page - 1) * pageSize, pageSize),
      bookingsRepository.countForUser(userId),
    ]);
    return {
      bookings,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / pageSize),
      },
    };
  },

  async cancel(userId: string, bookingId: string) {
    const result = await bookingsRepository.cancelAtomically(bookingId, userId);
    if (result.kind === "missing") {
      throw new AppError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    }
    if (result.kind === "not-owner") {
      throw new AppError(403, "FORBIDDEN", "Only the booking owner can cancel this booking.");
    }
    if (result.kind === "already-cancelled") {
      throw new AppError(409, "BOOKING_ALREADY_CANCELLED", "This booking has already been cancelled.");
    }
    if (result.kind === "event-started") {
      throw new AppError(409, "EVENT_ALREADY_STARTED", "A booking cannot be cancelled after the event has started.");
    }
    return { booking: result.booking };
  },
};
