import { MemoryRouter } from "react-router-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const authStorageKey = "event-ticket-booking.auth";
const accessToken = "events-test-token";

type EventResponse = {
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

function makeEvent(overrides: Partial<EventResponse> = {}): EventResponse {
  return {
    id: "e5b85c90-3da1-45af-a774-a276e66e2f30",
    eventCode: "LIVE-2030-01",
    name: "Moonlight Live",
    venue: "Riverside Arena",
    category: "concert",
    startsAt: "2030-07-12T18:30:00.000Z",
    ticketPricePaise: 125000,
    totalSeats: 20,
    availableSeats: 8,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    deletedAt: null,
    ...overrides,
  };
}

function eventsResponse(events: EventResponse[]) {
  return {
    events,
    pagination: { page: 1, pageSize: 100, totalItems: events.length, totalPages: events.length ? 1 : 0 },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fetchMock = vi.fn<typeof fetch>();

function renderEventsPage() {
  sessionStorage.setItem(
    authStorageKey,
    JSON.stringify({
      token: accessToken,
      user: { id: "user-events", email: "member@example.com", role: "USER" },
    }),
  );
  return render(
    <MemoryRouter initialEntries={["/events"]}>
      <App />
    </MemoryRouter>,
  );
}

function lastRequest(): Parameters<typeof fetch> {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("No backend request was made.");
  return call;
}

function expectAuthenticatedGet(path: string): URL {
  const [input, init] = lastRequest();
  const url = new URL(String(input), "http://localhost");
  expect(url.pathname).toBe(path);
  expect(init?.method).toBe("GET");
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${accessToken}`);
  return url;
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(jsonResponse(eventsResponse([])));
  vi.stubGlobal("fetch", fetchMock);
});

describe("upcoming events dashboard", () => {
  it("lets an authenticated user open the upcoming events dashboard", () => {
    renderEventsPage();

    expect(screen.getByRole("heading", { name: /upcoming events/i })).toBeInTheDocument();
  });

  it("requests upcoming events from the authenticated backend endpoint", async () => {
    renderEventsPage();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expectAuthenticatedGet("/api/events");
  });

  it("renders event details from the backend response envelope", async () => {
    const event = makeEvent();
    fetchMock.mockResolvedValue(jsonResponse(eventsResponse([event])));
    renderEventsPage();

    const card = await screen.findByRole("article", { name: event.name });
    const expectedDateTime = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(event.startsAt));

    expect(within(card).getByText(event.venue)).toBeInTheDocument();
    expect(within(card).getByText(event.category)).toBeInTheDocument();
    expect(within(card).getByText(expectedDateTime)).toBeInTheDocument();
    expect(within(card).getByText(new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
    }).format(event.ticketPricePaise / 100))).toBeInTheDocument();
    expect(within(card).getByText(/8 available/i)).toBeInTheDocument();
  });

  it("shows an accessible loading status while the events request is pending", () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    renderEventsPage();

    expect(screen.getByRole("status")).toHaveTextContent(/loading events/i);
  });

  it("shows an empty state without presenting hardcoded sample events", async () => {
    fetchMock.mockResolvedValue(jsonResponse(eventsResponse([])));
    renderEventsPage();

    expect(await screen.findByText(/no upcoming events/i)).toBeInTheDocument();
    expect(screen.queryByText(/sample event/i)).not.toBeInTheDocument();
  });

  it("shows a clear message when the backend cannot be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network unavailable"));
    renderEventsPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/unable to reach the server/i);
  });

  it("shows the backend error message when the events request fails", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: { code: "INTERNAL_SERVER_ERROR", message: "Events are temporarily unavailable." } }, 500),
    );
    renderEventsPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Events are temporarily unavailable.");
  });

  it("marks sold-out events and disables their booking action", async () => {
    const event = makeEvent({ name: "Sold Out Showcase", availableSeats: 0 });
    fetchMock.mockResolvedValue(jsonResponse(eventsResponse([event])));
    renderEventsPage();

    const card = await screen.findByRole("article", { name: event.name });
    expect(within(card).getByText(/sold out/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /book tickets/i })).toBeDisabled();
  });

  it("does not allow a past event to be booked if it appears in a stale response", async () => {
    const event = makeEvent({ name: "Past Event", startsAt: "2020-01-01T12:00:00.000Z" });
    fetchMock.mockResolvedValue(jsonResponse(eventsResponse([event])));
    renderEventsPage();

    const card = await screen.findByRole("article", { name: event.name });
    expect(within(card).getByRole("button", { name: /book tickets/i })).toBeDisabled();
  });
});
