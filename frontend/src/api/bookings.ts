import { parseBookingListResponse, parseBookingResponse, type Booking, type BookingListResponse } from "../types/booking";
import { ApiError, requestJson } from "./http";

function parseResponse<T>(parse: (value: unknown) => T, value: unknown): T {
  try {
    return parse(value);
  } catch {
    throw new ApiError("The server returned an invalid booking response.", "INVALID_RESPONSE", 502);
  }
}

export async function createBooking(token: string, eventId: string, tickets: number): Promise<Booking> {
  const response = await requestJson(`/api/events/${encodeURIComponent(eventId)}/book`, {
    method: "POST",
    token,
    body: { tickets },
  });
  return parseResponse(parseBookingResponse, response);
}

export async function getMyBookings(token: string): Promise<BookingListResponse> {
  const response = await requestJson("/api/bookings/me", { method: "GET", token });
  return parseResponse(parseBookingListResponse, response);
}

export async function cancelBooking(token: string, bookingId: string): Promise<Booking> {
  const response = await requestJson(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    method: "POST",
    token,
  });
  return parseResponse(parseBookingResponse, response);
}
