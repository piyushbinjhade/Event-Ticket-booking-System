export type Event = {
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

export type EventPagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

export type EventListResponse = {
  events: Event[];
  pagination: EventPagination;
};

export type EventSearchFilters = {
  name?: string;
  venue?: string;
  category?: string;
  startDate?: string;
  endDate?: string;
  minPricePaise?: number;
  maxPricePaise?: number;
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

function isPagination(value: unknown): value is EventPagination {
  return isRecord(value)
    && Number.isInteger(value.page)
    && Number.isInteger(value.pageSize)
    && Number.isInteger(value.totalItems)
    && Number.isInteger(value.totalPages);
}

export function parseEventListResponse(value: unknown): EventListResponse {
  if (
    !isRecord(value)
    || !Array.isArray(value.events)
    || !value.events.every(isEvent)
    || !isPagination(value.pagination)
  ) {
    throw new Error("The server returned an invalid events response.");
  }

  return { events: value.events, pagination: value.pagination };
}

export function parseEventMutationResponse(value: unknown): Event {
  if (!isRecord(value) || !isEvent(value.event)) {
    throw new Error("The server returned an invalid event response.");
  }
  return value.event;
}
