import type { Prisma } from "../../generated/prisma/client.js";
import { getPrismaClient } from "../../db/prisma.js";
import { AppError } from "../../errors/app-error.js";

type BookingCreationResult =
  | { kind: "created"; booking: Prisma.BookingGetPayload<{ include: { event: true } }> }
  | { kind: "missing" }
  | { kind: "event-started" }
  | { kind: "insufficient-seats" };

type BookingCancellationResult =
  | { kind: "cancelled"; booking: Prisma.BookingGetPayload<{ include: { event: true } }> }
  | { kind: "missing" }
  | { kind: "not-owner" }
  | { kind: "already-cancelled" }
  | { kind: "event-started" };

const maxInt32 = 2_147_483_647n;

export const bookingsRepository = {
  createAtomically(userId: string, eventId: string, tickets: number) {
    return getPrismaClient().$transaction(async (transaction): Promise<BookingCreationResult> => {
      const updatedEvents = await transaction.$queryRaw<
        Array<{ ticketPricePaise: number }>
      >`UPDATE "Event"
        SET "availableSeats" = "availableSeats" - ${tickets},
            "updatedAt" = clock_timestamp()
        WHERE "id" = ${eventId}::uuid
          AND "deletedAt" IS NULL
          AND "startsAt" > clock_timestamp()
          AND "availableSeats" >= ${tickets}
        RETURNING "ticketPricePaise"`;

      if (updatedEvents.length === 0) {
        const event = await transaction.event.findUnique({
          where: { id: eventId },
          select: { deletedAt: true, startsAt: true },
        });
        if (!event || event.deletedAt) return { kind: "missing" };
        if (event.startsAt.getTime() <= Date.now()) return { kind: "event-started" };
        return { kind: "insufficient-seats" };
      }

      const ticketPricePaise = updatedEvents[0]!.ticketPricePaise;
      const totalPriceBigInt = BigInt(ticketPricePaise) * BigInt(tickets);
      if (totalPriceBigInt > maxInt32) {
        throw new AppError(400, "VALIDATION_ERROR", "The requested booking total exceeds the supported paise range.");
      }

      const booking = await transaction.booking.create({
        data: {
          userId,
          eventId,
          tickets,
          ticketPricePaise,
          totalPricePaise: Number(totalPriceBigInt),
          status: "CONFIRMED",
        },
        include: { event: true },
      });

      return { kind: "created", booking };
    });
  },

  listForUser(userId: string, skip: number, take: number) {
    return getPrismaClient().booking.findMany({
      where: { userId },
      include: { event: true },
      orderBy: [{ bookedAt: "desc" }, { id: "desc" }],
      skip,
      take,
    });
  },

  countForUser(userId: string) {
    return getPrismaClient().booking.count({ where: { userId } });
  },

  cancelAtomically(bookingId: string, userId: string) {
    return getPrismaClient().$transaction(async (transaction): Promise<BookingCancellationResult> => {
      const current = await transaction.booking.findUnique({
        where: { id: bookingId },
        select: { id: true, userId: true, eventId: true, status: true, tickets: true },
      });
      if (!current) return { kind: "missing" };
      if (current.userId !== userId) return { kind: "not-owner" };
      if (current.status === "CANCELLED") return { kind: "already-cancelled" };

      const lockedEvent = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"::text AS "id" FROM "Event"
        WHERE "id" = ${current.eventId}::uuid
        FOR UPDATE`;
      if (lockedEvent.length === 0) return { kind: "missing" };

      const transitioned = await transaction.$queryRaw<Array<{ tickets: number }>>`
        UPDATE "Booking" AS booking
        SET "status" = 'CANCELLED'
        FROM "Event" AS event
        WHERE booking."id" = ${bookingId}::uuid
          AND booking."userId" = ${userId}::uuid
          AND booking."status" = 'CONFIRMED'
          AND event."id" = booking."eventId"
          AND event."startsAt" > clock_timestamp()
        RETURNING booking."tickets"`;

      if (transitioned.length === 0) {
        const latest = await transaction.booking.findUnique({
          where: { id: bookingId },
          select: { userId: true, status: true, event: { select: { startsAt: true } } },
        });
        if (!latest) return { kind: "missing" };
        if (latest.userId !== userId) return { kind: "not-owner" };
        if (latest.status === "CANCELLED") return { kind: "already-cancelled" };
        return { kind: "event-started" };
      }

      const restored = await transaction.$executeRaw`
        UPDATE "Event"
        SET "availableSeats" = "availableSeats" + ${transitioned[0]!.tickets},
            "updatedAt" = clock_timestamp()
        WHERE "id" = ${current.eventId}::uuid`;
      if (restored !== 1) {
        throw new Error("Could not restore event seats for the cancelled booking.");
      }

      const booking = await transaction.booking.findUnique({
        where: { id: bookingId },
        include: { event: true },
      });
      if (!booking) return { kind: "missing" };
      return { kind: "cancelled", booking };
    });
  },
};
