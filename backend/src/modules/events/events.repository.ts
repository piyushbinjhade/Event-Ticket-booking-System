import type { Prisma } from "../../generated/prisma/client.js";
import { getPrismaClient } from "../../db/prisma.js";

export const eventsRepository = {
  create(data: Prisma.EventCreateInput) {
    return getPrismaClient().event.create({ data });
  },

  findActiveById(id: string) {
    return getPrismaClient().event.findFirst({
      where: { id, deletedAt: null },
    });
  },

  updateActive(id: string, data: Prisma.EventUpdateManyMutationInput) {
    return getPrismaClient().event.updateMany({
      where: { id, deletedAt: null },
      data,
    });
  },

  addSeats(id: string, seats: number) {
    return getPrismaClient().event.updateMany({
      where: { id, deletedAt: null },
      data: {
        totalSeats: { increment: seats },
        availableSeats: { increment: seats },
      },
    });
  },

  softDelete(id: string, deletedAt: Date) {
    return getPrismaClient().event.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt },
    });
  },

  findById(id: string) {
    return getPrismaClient().event.findUnique({ where: { id } });
  },

  list(where: Prisma.EventWhereInput, skip: number, take: number) {
    return getPrismaClient().event.findMany({
      where,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      skip,
      take,
    });
  },

  count(where: Prisma.EventWhereInput) {
    return getPrismaClient().event.count({ where });
  },
};
