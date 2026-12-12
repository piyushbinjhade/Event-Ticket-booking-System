import type { Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "../../errors/app-error.js";
import {
  addSeatsSchema,
  createEventSchema,
  eventIdSchema,
  eventPaginationSchema,
  eventSearchSchema,
  updateEventSchema,
} from "./events.schema.js";
import { eventsService } from "./events.service.js";

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "The request contains invalid event data.");
  }
  return result.data;
}

function parseId(request: Request): string {
  return parse(eventIdSchema, request.params.id);
}

export const eventsController = {
  async create(request: Request, response: Response): Promise<void> {
    const input = parse(createEventSchema, request.body);
    response.status(201).json(await eventsService.create(input));
  },

  async list(request: Request, response: Response): Promise<void> {
    const pagination = parse(eventPaginationSchema, request.query);
    response.status(200).json(await eventsService.list(pagination));
  },

  async search(request: Request, response: Response): Promise<void> {
    const filters = parse(eventSearchSchema, request.query);
    response.status(200).json(await eventsService.search(filters));
  },

  async update(request: Request, response: Response): Promise<void> {
    const id = parseId(request);
    const input = parse(updateEventSchema, request.body);
    response.status(200).json(await eventsService.update(id, input));
  },

  async softDelete(request: Request, response: Response): Promise<void> {
    const id = parseId(request);
    response.status(200).json(await eventsService.softDelete(id));
  },

  async addSeats(request: Request, response: Response): Promise<void> {
    const id = parseId(request);
    const input = parse(addSeatsSchema, request.body);
    response.status(200).json(await eventsService.addSeats(id, input));
  },
};
