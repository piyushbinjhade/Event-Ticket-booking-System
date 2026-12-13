import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  eventListResponse,
  bookingId,
  bookingListResponse,
  bookingToken,
  installFetchMock,
  jsonResponse,
  makeBooking,
  renderUnauthenticated,
  renderAuthenticated,
  requestUrl,
} from "./booking-test-helpers";

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([]))));
});

describe("My bookings page", () => {
  it("loads the authenticated user's bookings from the exact backend endpoint", async () => {
    const fetchMock = vi.mocked(fetch);
    renderAuthenticated("/my-bookings");

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [input, init] = fetchMock.mock.calls[0]!;
    expect(requestUrl(input).pathname).toBe("/api/bookings/me");
    expect(init?.method).toBe("GET");
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${bookingToken}`);
  });

  it("displays event, booking-time price, total, ticket count, date and status from the response", async () => {
    const booking = makeBooking();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([booking]))));
    renderAuthenticated("/my-bookings");

    const row = await screen.findByRole("article", { name: booking.event.name });
    expect(within(row).getByText(booking.event.venue)).toBeInTheDocument();
    expect(within(row).getByText(/2 tickets/i)).toBeInTheDocument();
    expect(within(row).getByText(new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(125))).toBeInTheDocument();
    expect(within(row).getByText(new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(250))).toBeInTheDocument();
    expect(within(row).getByText("CONFIRMED")).toBeInTheDocument();
    const expectedDateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(booking.event.startsAt));
    expect(within(row).getByText(expectedDateTime)).toBeInTheDocument();
  });

  it("shows loading, empty and backend error states", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockReturnValue(new Promise<Response>(() => undefined)));
    const { unmount } = renderAuthenticated("/my-bookings");
    expect(screen.getByRole("status")).toHaveTextContent(/loading bookings/i);
    unmount();

    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([]))));
    renderAuthenticated("/my-bookings");
    expect(await screen.findByText(/no bookings yet/i)).toBeInTheDocument();
  });

  it("shows a useful backend error", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: { code: "INTERNAL_SERVER_ERROR", message: "Bookings are unavailable." } }, 500)));
    renderAuthenticated("/my-bookings");
    expect(await screen.findByRole("alert")).toHaveTextContent("Bookings are unavailable.");
  });

  it("shows only the bookings included in the authenticated user's API response", async () => {
    const mine = makeBooking({ id: bookingId, event: makeBooking().event });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([mine]))));
    renderAuthenticated("/my-bookings");

    expect(await screen.findByRole("article", { name: mine.event.name })).toBeInTheDocument();
    expect(screen.queryByText(/another user's private event/i)).not.toBeInTheDocument();
  });

  it("confirms cancellation, posts to the owner cancellation endpoint and refreshes booking history", async () => {
    const user = userEvent.setup();
    const booking = makeBooking();
    const refreshedEvent = { ...booking.event, availableSeats: booking.event.availableSeats + booking.tickets };
    const cancelled = makeBooking({ status: "CANCELLED", event: refreshedEvent });
    const fetchMock = installFetchMock(async (input, init) => {
      const path = requestUrl(input).pathname;
      if (path === `/api/bookings/${booking.id}/cancel`) return jsonResponse({ booking: cancelled });
      if (path === "/api/events" && init?.method === "GET") return jsonResponse(eventListResponse([refreshedEvent]));
      if (path === "/api/bookings/me" && init?.method === "GET") {
        return jsonResponse(bookingListResponse(fetchMock.mock.calls.some(([request]) => requestUrl(request).pathname === `/api/bookings/${booking.id}/cancel`) ? [cancelled] : [booking]));
      }
      return jsonResponse(bookingListResponse([booking]));
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAuthenticated("/my-bookings");
    const row = await screen.findByRole("article", { name: booking.event.name });
    await user.click(within(row).getByRole("button", { name: /cancel booking/i }));

    expect(window.confirm).toHaveBeenCalled();
    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname === `/api/bookings/${booking.id}/cancel` && init?.method === "POST")).toBe(true));
    const cancelRequest = fetchMock.mock.calls.find(([input]) => requestUrl(input).pathname === `/api/bookings/${booking.id}/cancel`);
    expect(cancelRequest?.[1]?.body).toBeUndefined();
    expect(await screen.findByText("CANCELLED")).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([input]) => requestUrl(input).pathname === "/api/bookings/me")).toHaveLength(2);
    expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname === "/api/events" && init?.method === "GET")).toBe(true);
  });

  it("does not cancel when the user declines confirmation", async () => {
    const booking = makeBooking();
    const user = userEvent.setup();
    const fetchMock = vi.mocked(fetch);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([booking]))));
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderAuthenticated("/my-bookings");
    const row = await screen.findByRole("article", { name: booking.event.name });
    await user.click(within(row).getByRole("button", { name: /cancel booking/i }));

    expect(fetchMock.mock.calls.some(([input]) => requestUrl(input).pathname.includes("/cancel"))).toBe(false);
  });

  it("does not offer cancellation for cancelled bookings or events that have started", async () => {
    const cancelled = makeBooking({ status: "CANCELLED" });
    const started = makeBooking({ id: "7bfb8790-9881-4f44-b6f9-82d0596b03b0", event: makeBooking({ event: { ...makeBooking().event, startsAt: "2020-01-01T12:00:00.000Z" } }).event });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(bookingListResponse([cancelled, started]))));
    renderAuthenticated("/my-bookings");

    const rows = await screen.findAllByRole("article");
    for (const row of rows) expect(within(row).queryByRole("button", { name: /cancel booking/i })).not.toBeInTheDocument();
  });

  it("shows already-cancelled conflicts and other cancellation errors", async () => {
    const booking = makeBooking();
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation((input) => requestUrl(input).pathname.endsWith("/cancel")
      ? Promise.resolve(jsonResponse({ error: { code: "BOOKING_ALREADY_CANCELLED", message: "This booking has already been cancelled." } }, 409))
      : Promise.resolve(jsonResponse(bookingListResponse([booking])))));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAuthenticated("/my-bookings");
    const row = await screen.findByRole("article", { name: booking.event.name });
    await user.click(within(row).getByRole("button", { name: /cancel booking/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/already been cancelled/i);
  });

  it("redirects unauthenticated visitors to login without requesting booking history", async () => {
    const fetchMock = installFetchMock(vi.fn<typeof fetch>());
    renderUnauthenticated("/my-bookings");

    expect(await screen.findByRole("heading", { name: /sign in/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
