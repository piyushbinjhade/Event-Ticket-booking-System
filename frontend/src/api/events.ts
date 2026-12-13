import { parseEventListResponse, parseEventMutationResponse, type Event, type EventListResponse, type EventSearchFilters } from "../types/event";
import { ApiError, requestJson } from "./http";

function queryFromFilters(filters: EventSearchFilters): Record<string, string | number | undefined> {
  return {
    name: filters.name,
    venue: filters.venue,
    category: filters.category,
    startDate: filters.startDate,
    endDate: filters.endDate,
    minPricePaise: filters.minPricePaise,
    maxPricePaise: filters.maxPricePaise,
  };
}

async function getEvents(path: string, token: string, query?: Record<string, string | number | undefined>): Promise<EventListResponse> {
  const response = await requestJson(path, { method: "GET", token, ...(query ? { query } : {}) });
  try {
    return parseEventListResponse(response);
  } catch {
    throw new ApiError("The server returned an invalid events response.", "INVALID_RESPONSE", 502);
  }
}

export function getUpcomingEvents(token: string): Promise<EventListResponse> {
  return getEvents("/api/events", token);
}

export function searchEvents(token: string, filters: EventSearchFilters): Promise<EventListResponse> {
  return getEvents("/api/events/search", token, queryFromFilters(filters));
}

async function mutateEvent(path: string, token: string, method: "POST" | "PUT" | "DELETE", body?: unknown): Promise<Event> {
  const response = await requestJson(path, {
    method,
    token,
    ...(body === undefined ? {} : { body }),
  });
  try {
    return parseEventMutationResponse(response);
  } catch {
    throw new ApiError("The server returned an invalid event response.", "INVALID_RESPONSE", 502);
  }
}

export type CreateEventPayload = {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPricePaise: number;
  totalSeats: number;
};

export type UpdateEventPayload = Omit<CreateEventPayload, "totalSeats">;

export function createEvent(token: string, event: CreateEventPayload): Promise<Event> {
  return mutateEvent("/api/events", token, "POST", event);
}

export function updateEvent(token: string, id: string, event: UpdateEventPayload): Promise<Event> {
  return mutateEvent(`/api/events/${encodeURIComponent(id)}`, token, "PUT", event);
}

export function softDeleteEvent(token: string, id: string): Promise<Event> {
  return mutateEvent(`/api/events/${encodeURIComponent(id)}`, token, "DELETE");
}

export function addEventSeats(token: string, id: string, seats: number): Promise<Event> {
  return mutateEvent(`/api/events/${encodeURIComponent(id)}/add-seats`, token, "POST", { seats });
}
