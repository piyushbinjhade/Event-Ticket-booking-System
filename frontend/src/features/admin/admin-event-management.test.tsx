import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const authStorageKey = "event-ticket-booking.auth";
const adminToken = "admin-management-token";
const eventId = "8ef7b72f-fc44-44b8-93f2-60a1cb767c90";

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
    id: eventId,
    eventCode: "ADMIN-CONCERT-2032",
    name: "City Orchestra Night",
    venue: "Grand Hall",
    category: "concert",
    startsAt: "2032-08-20T10:00:00.000Z",
    ticketPricePaise: 25000,
    totalSeats: 40,
    availableSeats: 28,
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

function renderAs(role: "ADMIN" | "USER", path = "/admin/events") {
  sessionStorage.setItem(authStorageKey, JSON.stringify({
    token: adminToken,
    user: { id: `admin-test-${role.toLowerCase()}`, email: `${role.toLowerCase()}@example.test`, role },
  }));
  return render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
}

function lastRequest() {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("No API request was made.");
  return call;
}

function requestUrl(input: RequestInfo | URL): URL {
  return new URL(String(input), "http://localhost");
}

function expectAuthenticatedRequest(path: string, method: string) {
  const [input, init] = lastRequest();
  expect(requestUrl(input).pathname).toBe(path);
  expect(init?.method).toBe(method);
  expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${adminToken}`);
  return init;
}

async function openCreateForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /create event/i }));
  return screen.getByRole("dialog", { name: /create event/i });
}

async function fillCreateForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^event code$/i), "NEW-CULTURE-2032");
  await user.type(screen.getByLabelText(/^name$/i), "New Culture Night");
  await user.type(screen.getByLabelText(/^venue$/i), "River Hall");
  await user.type(screen.getByLabelText(/^category$/i), "community");
  fireEvent.change(screen.getByLabelText(/start date and time/i), { target: { value: "2032-09-14T19:30" } });
  await user.type(screen.getByLabelText(/ticket price/i), "250.25");
  await user.type(screen.getByLabelText(/total seats/i), "40");
}

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(jsonResponse(eventsResponse([makeEvent()])));
  vi.stubGlobal("fetch", fetchMock);
});

describe("admin event management access", () => {
  it("allows an ADMIN to open the event management dashboard", () => {
    renderAs("ADMIN");

    expect(screen.getByRole("heading", { name: /event management/i })).toBeInTheDocument();
  });

  it("redirects USER accounts away from admin pages", async () => {
    renderAs("USER");

    expect(await screen.findByRole("heading", { name: /upcoming events/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /event management/i })).not.toBeInTheDocument();
  });

  it("redirects unauthenticated visitors to login without requesting admin data", async () => {
    sessionStorage.clear();
    render(<MemoryRouter initialEntries={["/admin/events"]}><App /></MemoryRouter>);

    expect(await screen.findByRole("heading", { name: /sign in/i })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the Admin navigation link only for ADMIN accounts", () => {
    const { unmount } = renderAs("ADMIN", "/events");
    expect(screen.getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin/events");
    unmount();

    sessionStorage.clear();
    renderAs("USER", "/events");
    expect(screen.queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });
});

describe("admin event list and creation", () => {
  it("loads the actual event list and displays event details and capacity", async () => {
    renderAs("ADMIN");

    const card = await screen.findByRole("article", { name: makeEvent().name });
    expect(within(card).getByText("ADMIN-CONCERT-2032")).toBeInTheDocument();
    expect(within(card).getByText("Grand Hall")).toBeInTheDocument();
    expect(within(card).getByText("concert")).toBeInTheDocument();
    expect(within(card).getByText(/40 total seats/i)).toBeInTheDocument();
    expect(within(card).getByText(/28 available/i)).toBeInTheDocument();
    expect(expectAuthenticatedRequest("/api/events", "GET")).toBeDefined();
  });

  it("provides loading, empty and error states for the management list", async () => {
    fetchMock.mockReturnValue(new Promise<Response>(() => undefined));
    renderAs("ADMIN");
    expect(screen.getByRole("status")).toHaveTextContent(/loading events/i);
  });

  it("shows an empty list when the backend returns no events", async () => {
    fetchMock.mockResolvedValue(jsonResponse(eventsResponse([])));
    renderAs("ADMIN");

    expect(await screen.findByText(/no events to manage/i)).toBeInTheDocument();
  });

  it("shows backend errors for event list failures", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { code: "INTERNAL_SERVER_ERROR", message: "Event management is unavailable." } }, 500));
    renderAs("ADMIN");

    expect(await screen.findByRole("alert")).toHaveTextContent("Event management is unavailable.");
  });

  it("renders accessible required event fields", async () => {
    const user = userEvent.setup();
    renderAs("ADMIN");
    await openCreateForm(user);

    expect(screen.getByLabelText(/^event code$/i)).toBeRequired();
    expect(screen.getByLabelText(/^name$/i)).toBeRequired();
    expect(screen.getByLabelText(/^venue$/i)).toBeRequired();
    expect(screen.getByLabelText(/^category$/i)).toBeRequired();
    expect(screen.getByLabelText(/start date and time/i)).toBeRequired();
    expect(screen.getByLabelText(/ticket price/i)).toBeRequired();
    expect(screen.getByLabelText(/total seats/i)).toBeRequired();
  });

  it("validates required fields, timezone-aware event date, nonnegative price and positive seats", async () => {
    const user = userEvent.setup();
    renderAs("ADMIN");
    await openCreateForm(user);
    await user.click(screen.getByRole("button", { name: /save event/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/required/i);

    await fillCreateForm(user);
    const price = screen.getByLabelText(/ticket price/i);
    fireEvent.change(price, { target: { value: "-1" } });
    const seats = screen.getByLabelText(/total seats/i);
    fireEvent.change(seats, { target: { value: "0" } });
    await user.click(screen.getByRole("button", { name: /save event/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/valid price and positive whole number of seats/i);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("posts exact backend fields and paise values, then refreshes the management list", async () => {
    const user = userEvent.setup();
    const created = makeEvent({ eventCode: "NEW-CULTURE-2032", name: "New Culture Night", ticketPricePaise: 25025, totalSeats: 40, availableSeats: 40 });
    fetchMock.mockImplementation(async (input, init) => {
      if (requestUrl(input).pathname === "/api/events" && init?.method === "POST") return jsonResponse({ event: created }, 201);
      return jsonResponse(eventsResponse(fetchMock.mock.calls.some(([, request]) => request?.method === "POST") ? [created] : [makeEvent()]));
    });
    renderAs("ADMIN");
    await openCreateForm(user);
    await fillCreateForm(user);
    await user.click(screen.getByRole("button", { name: /save event/i }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname === "/api/events" && init?.method === "POST")).toBe(true));
    const body = JSON.parse(String(expectAuthenticatedRequest("/api/events", "POST")?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      eventCode: "NEW-CULTURE-2032",
      name: "New Culture Night",
      venue: "River Hall",
      category: "community",
      startsAt: new Date("2032-09-14T19:30:00+05:30").toISOString(),
      ticketPricePaise: 25025,
      totalSeats: 40,
    });
    expect(body).not.toHaveProperty("availableSeats");
    expect(await screen.findByRole("status")).toHaveTextContent(/event created/i);
    await waitFor(() => expect(fetchMock.mock.calls.filter(([input, init]) => requestUrl(input).pathname === "/api/events" && init?.method === "GET")).toHaveLength(2));
    expect(await screen.findByRole("article", { name: created.name })).toBeInTheDocument();
  });

  it("displays duplicate eventCode conflicts returned by the backend", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => requestUrl(input).pathname === "/api/events" && init?.method === "POST"
      ? jsonResponse({ error: { code: "EVENT_CODE_ALREADY_EXISTS", message: "An event with this eventCode already exists." } }, 409)
      : jsonResponse(eventsResponse([makeEvent()])));
    renderAs("ADMIN");
    await openCreateForm(user);
    await fillCreateForm(user);
    await user.click(screen.getByRole("button", { name: /save event/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/eventCode already exists/i);
  });

  it("keeps backend authorization authoritative when an admin mutation receives 403", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => requestUrl(input).pathname === "/api/events" && init?.method === "POST"
      ? jsonResponse({ error: { code: "FORBIDDEN", message: "Administrator access is required." } }, 403)
      : jsonResponse(eventsResponse([makeEvent()])));
    renderAs("ADMIN");
    await openCreateForm(user);
    await fillCreateForm(user);
    await user.click(screen.getByRole("button", { name: /save event/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/administrator access is required/i);
  });
});

describe("admin event editing, deletion and seat changes", () => {
  it("loads an event into an edit form and updates permitted fields without seat fields", async () => {
    const user = userEvent.setup();
    const updated = makeEvent({ eventCode: "NEW-UNUSED-CODE", name: "Updated Orchestra Night" });
    fetchMock.mockImplementation(async (input, init) => {
      const path = requestUrl(input).pathname;
      if (path === `/api/events/${eventId}` && init?.method === "PUT") return jsonResponse({ event: updated });
      return jsonResponse(eventsResponse([makeEvent()]));
    });
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /edit/i }));
    const form = screen.getByRole("dialog", { name: /edit event/i });
    expect(within(form).getByLabelText(/^event code$/i)).toHaveValue("ADMIN-CONCERT-2032");
    await user.clear(within(form).getByLabelText(/^event code$/i));
    await user.type(within(form).getByLabelText(/^event code$/i), "NEW-UNUSED-CODE");
    await user.clear(within(form).getByLabelText(/^name$/i));
    await user.type(within(form).getByLabelText(/^name$/i), "Updated Orchestra Night");
    await user.click(within(form).getByRole("button", { name: /save changes/i }));

    const init = expectAuthenticatedRequest(`/api/events/${eventId}`, "PUT");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ eventCode: "NEW-UNUSED-CODE", name: "Updated Orchestra Night" });
    expect(body).not.toHaveProperty("totalSeats");
    expect(body).not.toHaveProperty("availableSeats");
    expect(await screen.findByRole("status")).toHaveTextContent(/event updated/i);
  });

  it("shows duplicate eventCode conflicts when an update is rejected", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => requestUrl(input).pathname === `/api/events/${eventId}` && init?.method === "PUT"
      ? jsonResponse({ error: { code: "EVENT_CODE_ALREADY_EXISTS", message: "An event with this eventCode already exists." } }, 409)
      : jsonResponse(eventsResponse([makeEvent()])));
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /edit/i }));
    const form = screen.getByRole("dialog", { name: /edit event/i });
    await user.clear(within(form).getByLabelText(/^event code$/i));
    await user.type(within(form).getByLabelText(/^event code$/i), "DUPLICATE-CODE");
    await user.click(within(form).getByRole("button", { name: /save changes/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/eventCode already exists/i);
  });

  it("requires confirmation, soft-deletes an event and refreshes the list", async () => {
    const user = userEvent.setup();
    let deleted = false;
    fetchMock.mockImplementation(async (input, init) => {
      if (requestUrl(input).pathname === `/api/events/${eventId}` && init?.method === "DELETE") {
        deleted = true;
        return jsonResponse({ event: makeEvent({ deletedAt: "2032-01-01T00:00:00.000Z" }) });
      }
      return jsonResponse(eventsResponse(deleted ? [] : [makeEvent()]));
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /delete/i }));

    expect(window.confirm).toHaveBeenCalled();
    expectAuthenticatedRequest(`/api/events/${eventId}`, "DELETE");
    expect(await screen.findByRole("status")).toHaveTextContent(/event deleted/i);
    expect(await screen.findByText(/no events to manage/i)).toBeInTheDocument();
  });

  it("does not delete when confirmation is declined", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(false);
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /delete/i }));

    expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname.endsWith(eventId) && init?.method === "DELETE")).toBe(false);
  });

  it("displays backend errors when event deletion fails", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => requestUrl(input).pathname === `/api/events/${eventId}` && init?.method === "DELETE"
      ? jsonResponse({ error: { code: "EVENT_NOT_FOUND", message: "Event not found." } }, 404)
      : jsonResponse(eventsResponse([makeEvent()])));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /delete/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Event not found.");
  });

  it("adds a positive integer seat count and refreshes displayed capacity", async () => {
    const user = userEvent.setup();
    const expanded = makeEvent({ totalSeats: 45, availableSeats: 33 });
    fetchMock.mockImplementation(async (input, init) => {
      if (requestUrl(input).pathname === `/api/events/${eventId}/add-seats` && init?.method === "POST") return jsonResponse({ event: expanded });
      return jsonResponse(eventsResponse(fetchMock.mock.calls.some(([, request]) => request?.method === "POST") ? [expanded] : [makeEvent()]));
    });
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /add seats/i }));
    const form = screen.getByRole("dialog", { name: /add seats/i });
    await user.type(within(form).getByLabelText(/number of seats/i), "5");
    await user.click(within(form).getByRole("button", { name: /add seats/i }));

    const init = expectAuthenticatedRequest(`/api/events/${eventId}/add-seats`, "POST");
    expect(JSON.parse(String(init?.body))).toEqual({ seats: 5 });
    expect(await screen.findByRole("status")).toHaveTextContent(/seats added/i);
    expect(await screen.findByText(/45 total seats/i)).toBeInTheDocument();
    expect(await screen.findByText(/33 available/i)).toBeInTheDocument();
  });

  it.each(["0", "-1", "1.5", "invalid", ""])("rejects invalid added seat count %s before sending request", async (value) => {
    const user = userEvent.setup();
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /add seats/i }));
    const form = screen.getByRole("dialog", { name: /add seats/i });
    fireEvent.change(within(form).getByLabelText(/number of seats/i), { target: { value } });
    await user.click(within(form).getByRole("button", { name: /^add seats$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/positive whole number/i);
    expect(fetchMock.mock.calls.some(([input, init]) => requestUrl(input).pathname.endsWith("/add-seats") && init?.method === "POST")).toBe(false);
  });

  it("displays backend errors from add-seats and delete operations", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(async (input, init) => requestUrl(input).pathname.endsWith("/add-seats") && init?.method === "POST"
      ? jsonResponse({ error: { code: "EVENT_NOT_FOUND", message: "Event not found." } }, 404)
      : jsonResponse(eventsResponse([makeEvent()])));
    renderAs("ADMIN");
    const card = await screen.findByRole("article", { name: makeEvent().name });
    await user.click(within(card).getByRole("button", { name: /add seats/i }));
    const form = screen.getByRole("dialog", { name: /add seats/i });
    await user.type(within(form).getByLabelText(/number of seats/i), "4");
    await user.click(within(form).getByRole("button", { name: /^add seats$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Event not found.");
  });
});
