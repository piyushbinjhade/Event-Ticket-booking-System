import { MemoryRouter } from "react-router-dom";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import App from "../../App";

export const bookingToken = "booking-ui-test-token";
export const eventId = "5d9dc17f-aed7-474a-8f49-534e4e32e44f";
export const bookingId = "2ded3a5b-6f5c-45e2-9715-13fb6db37ba0";
export const authStorageKey = "event-ticket-booking.auth";

export type EventFixture = {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPricePaise: number;
  totalSeats: number;
  availableSeats: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export type BookingFixture = {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  ticketPricePaise: number;
  totalPricePaise: number;
  bookedAt: string;
  status: "CONFIRMED" | "CANCELLED";
  event: EventFixture;
};

export function makeEvent(overrides: Partial<EventFixture> = {}): EventFixture {
  return {
    id: eventId,
    eventCode: "BOOKING-UI-2030",
    name: "Moonlight Live",
    venue: "Riverside Arena",
    category: "concert",
    startsAt: "2030-07-12T18:30:00.000Z",
    ticketPricePaise: 12500,
    totalSeats: 20,
    availableSeats: 8,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

export function makeBooking(overrides: Partial<BookingFixture> = {}): BookingFixture {
  const event = overrides.event ?? makeEvent();
  return {
    id: bookingId,
    userId: "booking-owner-1",
    eventId: event.id,
    tickets: 2,
    ticketPricePaise: 12500,
    totalPricePaise: 25000,
    bookedAt: "2026-12-01T09:30:00.000Z",
    status: "CONFIRMED",
    event,
    ...overrides,
  };
}

export function eventListResponse(events: EventFixture[]) {
  return {
    events,
    pagination: { page: 1, pageSize: 100, totalItems: events.length, totalPages: events.length ? 1 : 0 },
  };
}

export function bookingListResponse(bookings: BookingFixture[]) {
  return {
    bookings,
    pagination: { page: 1, pageSize: 100, totalItems: bookings.length, totalPages: bookings.length ? 1 : 0 },
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export function renderAuthenticated(path: "/events" | "/my-bookings" = "/events") {
  sessionStorage.setItem(authStorageKey, JSON.stringify({
    token: bookingToken,
    user: { id: "booking-owner-1", email: "owner@example.com", role: "USER" },
  }));
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

export function renderUnauthenticated(path: "/events" | "/my-bookings") {
  sessionStorage.removeItem(authStorageKey);
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

export function installFetchMock(implementation: typeof fetch) {
  const fetchMock = vi.fn<typeof fetch>(implementation);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function requestUrl(input: RequestInfo | URL): URL {
  return new URL(String(input), "http://localhost");
}
