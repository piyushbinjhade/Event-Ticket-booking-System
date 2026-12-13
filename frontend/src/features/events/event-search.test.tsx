import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const authStorageKey = "event-ticket-booking.auth";
const accessToken = "events-search-test-token";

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
    id: "435a6618-4fdb-4ff9-9e99-8944d7a15b12",
    eventCode: "SEARCH-2030-01",
    name: "Jazz at Dusk",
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
      user: { id: "user-search", email: "searcher@example.com", role: "USER" },
    }),
  );
  return render(
    <MemoryRouter initialEntries={["/events"]}>
      <App />
    </MemoryRouter>,
  );
}

function lastSearchUrl(): URL {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("No search request was made.");

  const url = new URL(String(call[0]), "http://localhost");
  expect(url.pathname).toBe("/api/events/search");
  expect(call[1]?.method).toBe("GET");
  expect(new Headers(call[1]?.headers).get("Authorization")).toBe(`Bearer ${accessToken}`);
  return url;
}

async function submitSearch(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /search events/i }));
  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([input]) =>
      new URL(String(input), "http://localhost").pathname === "/api/events/search",
    )).toBe(true);
  });
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(jsonResponse(eventsResponse([makeEvent()])));
  vi.stubGlobal("fetch", fetchMock);
});

describe("event search and filters", () => {
  it("searches by event name using the backend name query parameter", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("textbox", { name: /event name/i }), "Jazz");
    await submitSearch(user);

    expect(lastSearchUrl().searchParams.get("name")).toBe("Jazz");
    expect(await screen.findByRole("article", { name: "Jazz at Dusk" })).toBeInTheDocument();
  });

  it("searches by venue using the backend venue query parameter", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("textbox", { name: /venue/i }), "Riverside");
    await submitSearch(user);

    expect(lastSearchUrl().searchParams.get("venue")).toBe("Riverside");
  });

  it("searches by category using the backend category query parameter", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("textbox", { name: /category/i }), "concert");
    await submitSearch(user);

    expect(lastSearchUrl().searchParams.get("category")).toBe("concert");
  });

  it("sends a timezone-aware start and end date range", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: "2030-07-01T10:00" } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: "2030-07-31T18:00" } });
    await submitSearch(user);

    const query = lastSearchUrl().searchParams;
    const startDate = query.get("startDate");
    const endDate = query.get("endDate");
    expect(startDate).not.toBeNull();
    expect(endDate).not.toBeNull();
    expect(Number.isNaN(Date.parse(startDate ?? ""))).toBe(false);
    expect(Number.isNaN(Date.parse(endDate ?? ""))).toBe(false);
    expect(startDate).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/);
    expect(endDate).toMatch(/(?:Z|[+-]\d{2}:\d{2})$/);
  });

  it("sends minimum and maximum ticket price in integer paise", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("spinbutton", { name: /minimum ticket price/i }), "500");
    await user.type(screen.getByRole("spinbutton", { name: /maximum ticket price/i }), "2000");
    await submitSearch(user);

    const query = lastSearchUrl().searchParams;
    expect(query.get("minPricePaise")).toBe("50000");
    expect(query.get("maxPricePaise")).toBe("200000");
  });

  it("combines text, category, date and price filters in one search request", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("textbox", { name: /event name/i }), "Jazz");
    await user.type(screen.getByRole("textbox", { name: /venue/i }), "Riverside");
    await user.type(screen.getByRole("textbox", { name: /category/i }), "concert");
    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: "2030-07-01T10:00" } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: "2030-07-31T18:00" } });
    await user.type(screen.getByRole("spinbutton", { name: /minimum ticket price/i }), "500");
    await user.type(screen.getByRole("spinbutton", { name: /maximum ticket price/i }), "2000");
    await submitSearch(user);

    const query = lastSearchUrl().searchParams;
    expect(query.get("name")).toBe("Jazz");
    expect(query.get("venue")).toBe("Riverside");
    expect(query.get("category")).toBe("concert");
    expect(query.get("startDate")).not.toBeNull();
    expect(query.get("endDate")).not.toBeNull();
    expect(query.get("minPricePaise")).toBe("50000");
    expect(query.get("maxPricePaise")).toBe("200000");
  });

  it("clears all filters and reloads the unfiltered upcoming events endpoint", async () => {
    const user = userEvent.setup();
    renderEventsPage();

    await user.type(screen.getByRole("textbox", { name: /event name/i }), "Jazz");
    await submitSearch(user);
    await user.click(screen.getByRole("button", { name: /clear filters/i }));

    await waitFor(() => {
      const lastCall = fetchMock.mock.calls.at(-1);
      expect(lastCall).toBeDefined();
      expect(new URL(String(lastCall?.[0]), "http://localhost").pathname).toBe("/api/events");
    });
    expect(screen.getByRole("textbox", { name: /event name/i })).toHaveValue("");
  });

  it("shows a loading status while filtered results are being fetched", () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    renderEventsPage();

    expect(screen.getByRole("status")).toHaveTextContent(/loading events/i);
  });

  it("shows an accessible error when event search fails", async () => {
    fetchMock.mockRejectedValue(new TypeError("Network unavailable"));
    renderEventsPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/unable to reach the server/i);
  });
});
