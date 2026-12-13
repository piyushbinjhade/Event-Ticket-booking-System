import type { Event } from "./event";

export type BookingStatus = "CONFIRMED" | "CANCELLED";

export type Booking = {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  ticketPricePaise: number;
  totalPricePaise: number;
  bookedAt: string;
  status: BookingStatus;
  event: Event;
};

export type BookingPagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

export type BookingListResponse = {
  bookings: Booking[];
  pagination: BookingPagination;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEvent(value: unknown): value is Event {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.eventCode === "string"
    && typeof value.name === "string"
    && typeof value.venue === "string"
    && typeof value.category === "string"
    && typeof value.startsAt === "string"
    && Number.isInteger(value.ticketPricePaise)
    && Number.isInteger(value.totalSeats)
    && Number.isInteger(value.availableSeats)
    && typeof value.createdAt === "string"
    && typeof value.updatedAt === "string"
    && (typeof value.deletedAt === "string" || value.deletedAt === null);
}

export function isBooking(value: unknown): value is Booking {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.userId === "string"
    && typeof value.eventId === "string"
    && Number.isInteger(value.tickets)
    && Number.isInteger(value.ticketPricePaise)
    && Number.isInteger(value.totalPricePaise)
    && typeof value.bookedAt === "string"
    && (value.status === "CONFIRMED" || value.status === "CANCELLED")
    && isEvent(value.event);
}

function isPagination(value: unknown): value is BookingPagination {
  return isRecord(value)
    && Number.isInteger(value.page)
    && Number.isInteger(value.pageSize)
    && Number.isInteger(value.totalItems)
    && Number.isInteger(value.totalPages);
}

export function parseBookingListResponse(value: unknown): BookingListResponse {
  if (
    !isRecord(value)
    || !Array.isArray(value.bookings)
    || !value.bookings.every(isBooking)
    || !isPagination(value.pagination)
  ) {
    throw new Error("The server returned an invalid bookings response.");
  }
  return { bookings: value.bookings, pagination: value.pagination };
}

export function parseBookingResponse(value: unknown): Booking {
  if (!isRecord(value) || !isBooking(value.booking)) {
    throw new Error("The server returned an invalid booking response.");
  }
  return value.booking;
}
