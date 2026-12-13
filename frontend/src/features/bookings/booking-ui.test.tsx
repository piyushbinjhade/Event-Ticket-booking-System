import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookingToken,
  eventId,
  eventListResponse,
  installFetchMock,
  jsonResponse,
  makeBooking,
  makeEvent,
  renderAuthenticated,
  renderUnauthenticated,
  requestUrl,
} from "./booking-test-helpers";

const event = makeEvent();

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(eventListResponse([event]))));
});

describe("event booking interface", () => {
  it("opens a booking interface for an available event and shows its available seats", async () => {
    const user = userEvent.setup();
    renderAuthenticated();

    const card = await screen.findByRole("article", { name: event.name });
    expect(within(card).getByText(/8 available/i)).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    expect(screen.getByRole("dialog", { name: /book tickets/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/number of tickets/i)).toBeInTheDocument();
  });

  it("shows selected ticket count and calculates the displayed total from paise", async () => {
    const user = userEvent.setup();
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    const tickets = screen.getByRole("spinbutton", { name: /number of tickets/i });
    await user.clear(tickets);
    await user.type(tickets, "3");

    expect(screen.getByText(/3 tickets selected/i)).toBeInTheDocument();
    expect(screen.getByText(new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(375))).toBeInTheDocument();
  });

  it.each(["0", "-1", "1.5", "invalid", ""]) ("rejects ticket count %s without submitting", async (value) => {
    const user = userEvent.setup();
    const fetchMock = vi.mocked(fetch);
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    const tickets = screen.getByRole("spinbutton", { name: /number of tickets/i });
    fireEvent.change(tickets, { target: { value } });
    await user.click(screen.getByRole("button", { name: /^confirm booking$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/positive whole number/i);
    expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname === `/api/events/${eventId}/book` && init?.method === "POST")).toBe(false);
  });

  it("rejects ticket counts above available seats", async () => {
    const user = userEvent.setup();
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    await user.clear(screen.getByRole("spinbutton", { name: /number of tickets/i }));
    await user.type(screen.getByRole("spinbutton", { name: /number of tickets/i }), "9");
    await user.click(screen.getByRole("button", { name: /^confirm booking$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/available seats/i);
    expect(vi.mocked(fetch).mock.calls.some(([input]) => requestUrl(input).pathname.endsWith("/book"))).toBe(false);
  });

  it.each([
    ["sold out", makeEvent({ availableSeats: 0 })],
    ["past", makeEvent({ startsAt: "2020-01-01T12:00:00.000Z" })],
  ])("disables booking for a %s event", async (_description, fixture) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(eventListResponse([fixture]))));
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: fixture.name });
    expect(within(card).getByRole("button", { name: /book tickets/i })).toBeDisabled();
  });

  it("prevents unauthenticated users from opening or submitting a booking", async () => {
    const fetchMock = installFetchMock(vi.fn<typeof fetch>());
    renderUnauthenticated("/events");

    expect(await screen.findByRole("heading", { name: /sign in/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts only the requested ticket count, displays success and refreshes event availability", async () => {
    const user = userEvent.setup();
    let currentEvent = event;
    const created = makeBooking({ tickets: 2, totalPricePaise: 25000, event });
    const fetchMock = installFetchMock(async (input, init) => {
      const path = requestUrl(input).pathname;
      if (path === `/api/events/${eventId}/book`) return jsonResponse({ booking: created }, 201);
      if (path === "/api/events" && init?.method === "GET") {
        const result = jsonResponse(eventListResponse([currentEvent]));
        currentEvent = makeEvent({ availableSeats: 6 });
        return result;
      }
      return jsonResponse(eventListResponse([currentEvent]));
    });
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    const tickets = screen.getByRole("spinbutton", { name: /number of tickets/i });
    await user.clear(tickets);
    await user.type(tickets, "2");
    await user.click(screen.getByRole("button", { name: /^confirm booking$/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining(`/api/events/${eventId}/book`), expect.objectContaining({ method: "POST" })));
    const postCall = fetchMock.mock.calls.find(([input, init]) => requestUrl(input).pathname === `/api/events/${eventId}/book` && init?.method === "POST");
    expect(new Headers(postCall?.[1]?.headers).get("Authorization")).toBe(`Bearer ${bookingToken}`);
    expect(JSON.parse(String(postCall?.[1]?.body))).toEqual({ tickets: 2 });
    expect(JSON.parse(String(postCall?.[1]?.body))).not.toHaveProperty("totalPricePaise");
    expect(await screen.findByRole("status")).toHaveTextContent(/booking confirmed/i);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input]) => requestUrl(input).pathname === "/api/events")).toHaveLength(2));
    expect(await screen.findByText(/6 available/i)).toBeInTheDocument();
  });

  it("shows an insufficient-seat conflict from the backend", async () => {
    const user = userEvent.setup();
    installFetchMock(async (input) => requestUrl(input).pathname.endsWith("/book")
      ? jsonResponse({ error: { code: "INSUFFICIENT_SEATS", message: "There are not enough available seats for this booking." } }, 409)
      : jsonResponse(eventListResponse([event])));
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    await user.click(screen.getByRole("button", { name: /^confirm booking$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/not enough available seats/i);
  });

  it("prevents duplicate booking submissions while the request is pending", async () => {
    const user = userEvent.setup();
    let finishBooking: ((response: Response) => void) | undefined;
    const fetchMock = installFetchMock((input) => requestUrl(input).pathname.endsWith("/book")
      ? new Promise<Response>((resolve) => { finishBooking = resolve; })
      : Promise.resolve(jsonResponse(eventListResponse([event]))));
    renderAuthenticated();
    const card = await screen.findByRole("article", { name: event.name });
    await user.click(within(card).getByRole("button", { name: /book tickets/i }));
    await user.click(screen.getByRole("button", { name: /^confirm booking$/i }));

    expect(screen.getByRole("button", { name: /booking/i })).toBeDisabled();
    expect(fetchMock.mock.calls.filter(([input]) => requestUrl(input).pathname.endsWith("/book"))).toHaveLength(1);
    finishBooking?.(jsonResponse({ booking: makeBooking() }, 201));
  });
});
