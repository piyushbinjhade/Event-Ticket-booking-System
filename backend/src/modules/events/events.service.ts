import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "../../errors/app-error.js";
import { eventsRepository } from "./events.repository.js";
import type {
  AddSeatsInput,
  CreateEventInput,
  EventSearchInput,
  UpdateEventInput,
} from "./events.schema.js";

const pageSizeDefault = 100;
const pageDefault = 1;

function throwIfDuplicateCode(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new AppError(409, "EVENT_CODE_ALREADY_EXISTS", "An event with this eventCode already exists.");
  }
  throw error;
}

function notFound(): AppError {
  return new AppError(404, "EVENT_NOT_FOUND", "Event not found.");
}

function baseUpcomingFilter(): Prisma.EventWhereInput {
  return { startsAt: { gt: new Date() }, deletedAt: null };
}

function pagination(filters: Pick<EventSearchInput, "page" | "pageSize">) {
  const page = filters.page ?? pageDefault;
  const size = filters.pageSize ?? pageSizeDefault;
  return { page, pageSize: size, skip: (page - 1) * size, take: size };
}

export const eventsService = {
  async create(input: CreateEventInput) {
    try {
      const event = await eventsRepository.create({
        eventCode: input.eventCode,
        name: input.name,
        venue: input.venue,
        category: input.category,
        startsAt: input.startsAt,
        ticketPricePaise: input.ticketPricePaise,
        totalSeats: input.totalSeats,
        availableSeats: input.totalSeats,
      });
      return { event };
    } catch (error) {
      return throwIfDuplicateCode(error);
    }
  },

  async list(filters: Pick<EventSearchInput, "page" | "pageSize">) {
    const where = baseUpcomingFilter();
    const page = pagination(filters);
    const [events, totalItems] = await Promise.all([
      eventsRepository.list(where, page.skip, page.take),
      eventsRepository.count(where),
    ]);
    return {
      events,
      pagination: {
        page: page.page,
        pageSize: page.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / page.pageSize),
      },
    };
  },

  async search(filters: EventSearchInput) {
    const where: Prisma.EventWhereInput = baseUpcomingFilter();
    if (filters.name) where.name = { contains: filters.name, mode: "insensitive" };
    if (filters.venue) where.venue = { contains: filters.venue, mode: "insensitive" };
    if (filters.category) where.category = { equals: filters.category, mode: "insensitive" };

    if (filters.startDate || filters.endDate) {
      where.startsAt = {
        gt: new Date(),
        ...(filters.startDate ? { gte: filters.startDate } : {}),
        ...(filters.endDate ? { lte: filters.endDate } : {}),
      };
    }

    if (filters.minPricePaise !== undefined || filters.maxPricePaise !== undefined) {
      where.ticketPricePaise = {
        ...(filters.minPricePaise !== undefined ? { gte: filters.minPricePaise } : {}),
        ...(filters.maxPricePaise !== undefined ? { lte: filters.maxPricePaise } : {}),
      };
    }

    const page = pagination(filters);
    const [events, totalItems] = await Promise.all([
      eventsRepository.list(where, page.skip, page.take),
      eventsRepository.count(where),
    ]);
    return {
      events,
      pagination: {
        page: page.page,
        pageSize: page.pageSize,
        totalItems,
        totalPages: Math.ceil(totalItems / page.pageSize),
      },
    };
  },

  async update(id: string, input: UpdateEventInput) {
    const current = await eventsRepository.findActiveById(id);
    if (!current) throw notFound();

    try {
      const changed = await eventsRepository.updateActive(id, input);
      if (changed.count === 0) throw notFound();
      const event = await eventsRepository.findById(id);
      if (!event || event.deletedAt) throw notFound();
      return { event };
    } catch (error) {
      return throwIfDuplicateCode(error);
    }
  },

  async softDelete(id: string) {
    const changed = await eventsRepository.softDelete(id, new Date());
    if (changed.count === 0) throw notFound();
    const event = await eventsRepository.findById(id);
    if (!event) throw notFound();
    return { event };
  },

  async addSeats(id: string, input: AddSeatsInput) {
    const changed = await eventsRepository.addSeats(id, input.seats);
    if (changed.count === 0) throw notFound();
    const event = await eventsRepository.findById(id);
    if (!event || event.deletedAt) throw notFound();
    return { event };
  },
};
