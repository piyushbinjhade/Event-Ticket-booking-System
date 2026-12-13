import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import { app } from "../../app.js";
import { testPrisma } from "./setup.js";

type UserContext = { userId: string; token: string };
type EventFixture = {
  id: string;
  eventCode: string;
  name: string;
  ticketPricePaise: number;
  totalSeats: number;
  availableSeats: number;
};
type BookingResponse = {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  ticketPricePaise: number;
  totalPricePaise: number;
  bookedAt: string;
  status: "CONFIRMED" | "CANCELLED";
  event?: {
    id: string;
    eventCode: string;
    name: string;
    venue: string;
    category: string;
    startsAt: string;
  };
};

const uniqueValue = (prefix: string) => `${prefix}-${randomUUID()}`;

async function createUserContext(): Promise<UserContext> {
  const email = `${uniqueValue("booking-user")}@example.test`;
  const user = await testPrisma.user.create({
    data: { email, passwordHash: "unused-booking-fixture", role: "USER" },
    select: { id: true },
  });
  const token = jwt.sign(
    { email, role: "USER" },
    env.jwtSecret,
    { subject: user.id, algorithm: "HS256", expiresIn: "1h" },
  );

  return { userId: user.id, token };
}

function authorized(user: UserContext) {
  return { Authorization: `Bearer ${user.token}` };
}

async function createEventFixture(options: {
  totalSeats?: number;
  availableSeats?: number;
  startsAt?: Date;
  deletedAt?: Date | null;
} = {}): Promise<EventFixture> {
  const totalSeats = options.totalSeats ?? 6;
  const event = await testPrisma.event.create({
    data: {
      eventCode: uniqueValue("BOOKING").toUpperCase(),
      name: uniqueValue("Booking event"),
      venue: uniqueValue("Booking venue"),
      category: uniqueValue("booking-test"),
      startsAt: options.startsAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      ticketPricePaise: 12500,
      totalSeats,
      availableSeats: options.availableSeats ?? totalSeats,
      ...(options.deletedAt ? { deletedAt: options.deletedAt } : {}),
    },
  });

  return {
    id: event.id,
    eventCode: event.eventCode,
    name: event.name,
    ticketPricePaise: event.ticketPricePaise,
    totalSeats: event.totalSeats,
    availableSeats: event.availableSeats,
  };
}

function postBooking(user: UserContext, eventId: string, body: Record<string, unknown>) {
  return request(app)
    .post(`/api/events/${eventId}/book`)
    .set(authorized(user))
    .send(body);
}

async function createBooking(
  user: UserContext,
  event: EventFixture,
  tickets = 1,
): Promise<BookingResponse> {
  const response = await postBooking(user, event.id, { tickets });
  expect(response.status).toBe(201);
  expect(response.body.booking).toBeDefined();
  return response.body.booking as BookingResponse;
}

async function readEventSeats(eventId: string) {
  return testPrisma.event.findUnique({
    where: { id: eventId },
    select: { totalSeats: true, availableSeats: true },
  });
}

async function readMyBookings(user: UserContext): Promise<BookingResponse[]> {
  const response = await request(app)
    .get("/api/bookings/me")
    .set(authorized(user));
  expect(response.status).toBe(200);
  expect(response.body.bookings).toBeInstanceOf(Array);
  return response.body.bookings as BookingResponse[];
}

describe("Booking API", () => {
  beforeAll(async () => {
    const rows = await testPrisma.$queryRaw<
      Array<{ database_name: string }>
    >`SELECT current_database() AS database_name`;

    expect(rows[0]?.database_name).toBe("event_ticket_booking_test");
  });

  afterAll(async () => {
    await testPrisma.$disconnect();
  });

  describe("POST /api/events/:id/book", () => {
    it("requires authentication", async () => {
      const event = await createEventFixture();
      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .send({ tickets: 2 });

      expect(response.status).toBe(401);
      expect(response.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
    });

    it.each([
      ["zero", { tickets: 0 }],
      ["negative", { tickets: -1 }],
      ["decimal", { tickets: 1.5 }],
      ["missing", {}],
      ["string", { tickets: "2" }],
      ["null", { tickets: null }],
    ])("rejects %s ticket counts without changing seats", async (_label, body) => {
      const user = await createUserContext();
      const event = await createEventFixture();
      const response = await postBooking(user, event.id, body);
      const seats = await readEventSeats(event.id);

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
      expect(seats).toEqual({
        totalSeats: event.totalSeats,
        availableSeats: event.availableSeats,
      });
      expect(await readMyBookings(user)).toEqual([]);
    });

    it("rejects requests containing a client-supplied total price", async () => {
      const user = await createUserContext();
      const event = await createEventFixture();
      const response = await postBooking(user, event.id, {
        tickets: 2,
        totalPricePaise: 1,
      });

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
    });

    it("rejects booking more tickets than available and makes no partial changes", async () => {
      const user = await createUserContext();
      const event = await createEventFixture({ totalSeats: 1, availableSeats: 1 });
      const response = await postBooking(user, event.id, { tickets: 2 });

      expect(response.status).toBe(409);
      expect(response.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 1, availableSeats: 1 });
      expect(await readMyBookings(user)).toEqual([]);
    });

    it("rejects booking a past event without changing seats", async () => {
      const user = await createUserContext();
      const event = await createEventFixture({
        startsAt: new Date(Date.now() - 60 * 1000),
      });
      const response = await postBooking(user, event.id, { tickets: 1 });

      expect(response.status).toBe(409);
      expect(await readEventSeats(event.id)).toEqual({
        totalSeats: event.totalSeats,
        availableSeats: event.availableSeats,
      });
      expect(await readMyBookings(user)).toEqual([]);
    });

    it("returns 404 for a missing event", async () => {
      const user = await createUserContext();
      const response = await postBooking(user, randomUUID(), { tickets: 1 });

      expect(response.status).toBe(404);
    });

    it("rejects booking a soft-deleted event", async () => {
      const user = await createUserContext();
      const event = await createEventFixture({ deletedAt: new Date() });
      const response = await postBooking(user, event.id, { tickets: 1 });

      expect(response.status).toBe(404);
      expect(await readEventSeats(event.id)).toEqual({
        totalSeats: event.totalSeats,
        availableSeats: event.availableSeats,
      });
      expect(await readMyBookings(user)).toEqual([]);
    });

    it("stores booking details and deducts exactly the requested seats", async () => {
      const user = await createUserContext();
      const event = await createEventFixture({ totalSeats: 5, availableSeats: 5 });
      const response = await postBooking(user, event.id, { tickets: 2 });

      expect(response.status).toBe(201);
      expect(response.body.booking).toMatchObject({
        userId: user.userId,
        eventId: event.id,
        tickets: 2,
        ticketPricePaise: event.ticketPricePaise,
        totalPricePaise: event.ticketPricePaise * 2,
        status: "CONFIRMED",
        bookedAt: expect.any(String),
      });
      expect(new Date(response.body.booking.bookedAt).toString()).not.toBe("Invalid Date");
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 5, availableSeats: 3 });
    });

    it("calculates totalPricePaise from the event price and ticket count", async () => {
      const user = await createUserContext();
      const event = await createEventFixture();
      const booking = await createBooking(user, event, 3);

      expect(booking.ticketPricePaise).toBe(event.ticketPricePaise);
      expect(booking.totalPricePaise).toBe(event.ticketPricePaise * 3);
    });
  });

  describe("GET /api/bookings/me", () => {
    it("requires authentication", async () => {
      const response = await request(app).get("/api/bookings/me");

      expect(response.status).toBe(401);
      expect(response.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
    });

    it("returns only the caller's bookings with event and price details", async () => {
      const owner = await createUserContext();
      const otherUser = await createUserContext();
      const ownerEvent = await createEventFixture();
      const otherEvent = await createEventFixture();
      const ownerBooking = await createBooking(owner, ownerEvent, 2);
      const otherBooking = await createBooking(otherUser, otherEvent, 1);

      const bookings = await readMyBookings(owner);
      expect(bookings.map((booking) => booking.id)).toContain(ownerBooking.id);
      expect(bookings.map((booking) => booking.id)).not.toContain(otherBooking.id);
      expect(bookings[0]).toMatchObject({
        userId: owner.userId,
        eventId: ownerEvent.id,
        tickets: 2,
        ticketPricePaise: ownerEvent.ticketPricePaise,
        totalPricePaise: ownerEvent.ticketPricePaise * 2,
        status: "CONFIRMED",
        event: {
          id: ownerEvent.id,
          eventCode: ownerEvent.eventCode,
          name: ownerEvent.name,
          venue: expect.any(String),
          category: expect.any(String),
          startsAt: expect.any(String),
        },
      });
    });
  });

  describe("POST /api/bookings/:id/cancel", () => {
    it("requires authentication", async () => {
      const response = await request(app)
        .post(`/api/bookings/${randomUUID()}/cancel`);

      expect(response.status).toBe(401);
    });

    it("allows only the booking owner to cancel", async () => {
      const owner = await createUserContext();
      const otherUser = await createUserContext();
      const event = await createEventFixture({ totalSeats: 4, availableSeats: 4 });
      const booking = await createBooking(owner, event, 2);
      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set(authorized(otherUser));

      expect(response.status).toBe(403);
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 4, availableSeats: 2 });
      expect((await readMyBookings(owner)).find((item) => item.id === booking.id)?.status)
        .toBe("CONFIRMED");
    });

    it("marks cancellation and restores the booked seats exactly once", async () => {
      const owner = await createUserContext();
      const event = await createEventFixture({ totalSeats: 4, availableSeats: 4 });
      const booking = await createBooking(owner, event, 3);

      const firstCancel = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set(authorized(owner));
      expect(firstCancel.status).toBe(200);
      expect(firstCancel.body.booking).toMatchObject({ id: booking.id, status: "CANCELLED" });
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 4, availableSeats: 4 });

      const secondCancel = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set(authorized(owner));
      expect(secondCancel.status).toBe(409);
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 4, availableSeats: 4 });
    });

    it("rejects cancellation after the event has started", async () => {
      const owner = await createUserContext();
      const event = await createEventFixture({ totalSeats: 3, availableSeats: 3 });
      const booking = await createBooking(owner, event, 2);
      await testPrisma.event.update({
        where: { id: event.id },
        data: { startsAt: new Date(Date.now() - 60 * 1000) },
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set(authorized(owner));

      expect(response.status).toBe(409);
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 3, availableSeats: 1 });
      expect((await readMyBookings(owner)).find((item) => item.id === booking.id)?.status)
        .toBe("CONFIRMED");
    });

    it("returns 404 for an unknown booking", async () => {
      const owner = await createUserContext();
      const response = await request(app)
        .post(`/api/bookings/${randomUUID()}/cancel`)
        .set(authorized(owner));

      expect(response.status).toBe(404);
    });
  });

  describe("booking transaction and concurrency", () => {
    it("leaves no partial booking or seat deduction when capacity is insufficient", async () => {
      const user = await createUserContext();
      const event = await createEventFixture({ totalSeats: 1, availableSeats: 1 });
      const response = await postBooking(user, event.id, { tickets: 2 });

      expect(response.status).toBe(409);
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 1, availableSeats: 1 });
      expect(await readMyBookings(user)).toEqual([]);
    });

    it("allows exactly one of two simultaneous requests for the final seat", async () => {
      const firstUser = await createUserContext();
      const secondUser = await createUserContext();
      const event = await createEventFixture({ totalSeats: 1, availableSeats: 1 });

      const responses = await Promise.all([
        postBooking(firstUser, event.id, { tickets: 1 }),
        postBooking(secondUser, event.id, { tickets: 1 }),
      ]);

      expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
      expect(responses.filter((response) => response.status === 409)).toHaveLength(1);
      const conflict = responses.find((response) => response.status === 409);
      expect(conflict?.body.error).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
      });
      expect(await readEventSeats(event.id)).toEqual({ totalSeats: 1, availableSeats: 0 });

      const firstBookings = await readMyBookings(firstUser);
      const secondBookings = await readMyBookings(secondUser);
      const confirmed = [...firstBookings, ...secondBookings]
        .filter((booking) => booking.eventId === event.id && booking.status === "CONFIRMED");
      expect(confirmed).toHaveLength(1);
      expect(confirmed[0]?.tickets).toBe(1);
    });
  });
});
