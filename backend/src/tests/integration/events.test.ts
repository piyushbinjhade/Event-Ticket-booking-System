import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { env } from "../../config/env.js";
import { app } from "../../app.js";
import { testPrisma } from "./setup.js";

type Role = "USER" | "ADMIN";
type AuthContext = { userId: string; token: string };
type EventSearchFilters = {
  name?: string;
  venue?: string;
  category?: string;
  startDate?: string;
  endDate?: string;
  minPricePaise?: string;
  maxPricePaise?: string;
  page?: string;
  pageSize?: string;
};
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
  deletedAt?: string | null;
};

const uniqueValue = (prefix: string) => `${prefix}-${randomUUID()}`;

async function createAuthContext(role: Role): Promise<AuthContext> {
  const email = `${uniqueValue("events")}@example.test`;
  const user = await testPrisma.user.create({
    data: { email, passwordHash: "unused-integration-fixture", role },
    select: { id: true },
  });
  const token = jwt.sign(
    { email, role },
    env.jwtSecret,
    { subject: user.id, algorithm: "HS256", expiresIn: "1h" },
  );

  return { userId: user.id, token };
}

function authorized(context: AuthContext) {
  return { Authorization: `Bearer ${context.token}` };
}

function eventInput(overrides: Partial<EventResponse> = {}) {
  return {
    eventCode: uniqueValue("EVT").toUpperCase(),
    name: uniqueValue("Community gathering"),
    venue: uniqueValue("Central hall"),
    category: "community",
    startsAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
    ticketPricePaise: 25000,
    totalSeats: 40,
    ...overrides,
  };
}

async function createEvent(context: AuthContext, overrides: Partial<EventResponse> = {}) {
  const response = await request(app)
    .post("/api/events")
    .set(authorized(context))
    .send(eventInput(overrides));

  expect(response.status).toBe(201);
  expect(response.body.event).toBeDefined();
  return response.body.event as EventResponse;
}

async function readEventRow(id: string) {
  const rows = await testPrisma.$queryRaw<
    Array<{
      id: string;
      eventCode: string;
      name: string;
      venue: string;
      category: string;
      startsAt: Date;
      ticketPricePaise: number;
      deletedAt: Date | null;
      totalSeats: number;
      availableSeats: number;
    }>
  >`SELECT "id"::text AS "id", "eventCode", "name", "venue", "category", "startsAt", "ticketPricePaise", "deletedAt", "totalSeats", "availableSeats"
    FROM "Event" WHERE "id"::text = ${id}`;

  return rows[0];
}

async function search(context: AuthContext, filters: EventSearchFilters) {
  return request(app)
    .get("/api/events/search")
    .set(authorized(context))
    .query(filters);
}

describe("Events API", () => {
  beforeAll(async () => {
    const rows = await testPrisma.$queryRaw<
      Array<{ database_name: string }>
    >`SELECT current_database() AS database_name`;

    expect(rows[0]?.database_name).toBe("event_ticket_booking_test");
  });

  afterAll(async () => {
    await testPrisma.$disconnect();
  });

  describe("POST /api/events", () => {
    it("allows an authenticated admin to create an event with initialized seats", async () => {
      const admin = await createAuthContext("ADMIN");
      const input = eventInput();
      const response = await request(app)
        .post("/api/events")
        .set(authorized(admin))
        .send(input);

      expect(response.status).toBe(201);
      expect(response.body.event).toMatchObject({
        ...input,
        totalSeats: input.totalSeats,
        availableSeats: input.totalSeats,
      });
      expect(response.body.event.id).toEqual(expect.any(String));
      expect(response.body.event).not.toHaveProperty("passwordHash");
    });

    it("rejects creation by an authenticated USER", async () => {
      const user = await createAuthContext("USER");
      const response = await request(app)
        .post("/api/events")
        .set(authorized(user))
        .send(eventInput());

      expect(response.status).toBe(403);
      expect(response.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    });

    it("rejects unauthenticated creation", async () => {
      const response = await request(app).post("/api/events").send(eventInput());

      expect(response.status).toBe(401);
      expect(response.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    });

    it.each(["eventCode", "name", "venue", "category", "startsAt", "ticketPricePaise", "totalSeats"])(
      "requires %s",
      async (field) => {
        const admin = await createAuthContext("ADMIN");
        const input = eventInput();
        delete (input as Record<string, unknown>)[field];
        const response = await request(app)
          .post("/api/events")
          .set(authorized(admin))
          .send(input);

        expect(response.status).toBe(400);
        expect(response.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
      },
    );

    it.each([
      ["requires a timezone-aware ISO 8601 start", { startsAt: "2030-01-10T12:00:00" }],
      ["rejects a negative ticket price", { ticketPricePaise: -1 }],
      ["rejects zero total seats", { totalSeats: 0 }],
      ["accepts an extensible category", { category: "community" }],
    ])("%s", async (_caseName, overrides) => {
      const admin = await createAuthContext("ADMIN");
      const response = await request(app)
        .post("/api/events")
        .set(authorized(admin))
        .send(eventInput(overrides));

      if (_caseName === "accepts an extensible category") {
        expect(response.status).toBe(201);
        expect(response.body.event.category).toBe("community");
      } else {
        expect(response.status).toBe(400);
      }
    });

    it("rejects an eventCode already used by another event", async () => {
      const admin = await createAuthContext("ADMIN");
      const first = await createEvent(admin);
      const duplicate = await request(app)
        .post("/api/events")
        .set(authorized(admin))
        .send(eventInput({ eventCode: first.eventCode }));

      expect(duplicate.status).toBe(409);
      expect(duplicate.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    });
  });

  describe("GET /api/events", () => {
    it("requires authentication", async () => {
      const response = await request(app).get("/api/events");

      expect(response.status).toBe(401);
    });

    it("lists upcoming non-deleted events with the established event envelope", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const upcoming = await createEvent(admin, {
        startsAt: new Date(Date.now() + 60 * 1000).toISOString(),
      });
      const past = await createEvent(admin, {
        startsAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      });
      const deleted = await createEvent(admin);
      const deleteResponse = await request(app)
        .delete(`/api/events/${deleted.id}`)
        .set(authorized(admin));
      expect([200, 204]).toContain(deleteResponse.status);

      const response = await request(app)
        .get("/api/events")
        .set(authorized(user));
      const listed = response.body.events as EventResponse[];

      expect(response.status).toBe(200);
      expect(listed.map((event) => event.id)).toContain(upcoming.id);
      expect(listed.map((event) => event.id)).not.toContain(past.id);
      expect(listed.map((event) => event.id)).not.toContain(deleted.id);
      expect(listed[0]).toMatchObject({
        eventCode: expect.any(String),
        name: expect.any(String),
        venue: expect.any(String),
        category: expect.any(String),
        startsAt: expect.any(String),
        ticketPricePaise: expect.any(Number),
        totalSeats: expect.any(Number),
        availableSeats: expect.any(Number),
      });
    });
  });

  describe("GET /api/events/search", () => {
    it("requires authentication", async () => {
      const response = await request(app).get("/api/events/search");

      expect(response.status).toBe(401);
    });

    it("searches by name, venue and category", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const name = uniqueValue("Search Gala");
      const venue = uniqueValue("Harbor Pavilion");
      const category = uniqueValue("community");
      const target = await createEvent(admin, {
        name,
        venue,
        category,
      });
      const distractor = await createEvent(admin, {
        name: "Different Event",
        venue: "Different Venue",
        category: "concert",
      });

      for (const filter of [
        { name },
        { venue },
        { category },
      ]) {
        const response = await search(user, filter);
        expect(response.status).toBe(200);
        const ids = (response.body.events as EventResponse[]).map((event) => event.id);
        expect(ids).toContain(target.id);
        expect(ids).not.toContain(distractor.id);
      }
    });

    it("filters by startDate and endDate", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const category = uniqueValue("date-range");
      const inside = await createEvent(admin, { startsAt: "2031-06-15T12:00:00.000Z", category });
      const before = await createEvent(admin, { startsAt: "2031-05-15T12:00:00.000Z", category });
      await createEvent(admin, { startsAt: "2031-07-15T12:00:00.000Z", category });
      const response = await search(user, {
        category,
        startDate: "2031-06-01T00:00:00.000Z",
        endDate: "2031-06-30T23:59:59.999Z",
      });

      expect(response.status).toBe(200);
      const ids = (response.body.events as EventResponse[]).map((event) => event.id);
      expect(ids).toContain(inside.id);
      expect(ids).not.toContain(before.id);
    });

    it("filters by minimum and maximum ticket price in paise", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const category = uniqueValue("price-range");
      const below = await createEvent(admin, { ticketPricePaise: 10000, category });
      const inside = await createEvent(admin, { ticketPricePaise: 30000, category });
      const above = await createEvent(admin, { ticketPricePaise: 70000, category });

      const minimum = await search(user, { category, minPricePaise: "25000" });
      const maximum = await search(user, { category, maxPricePaise: "50000" });
      const range = await search(user, { category, minPricePaise: "25000", maxPricePaise: "50000" });

      const minimumIds = (minimum.body.events as EventResponse[]).map((event) => event.id);
      const maximumIds = (maximum.body.events as EventResponse[]).map((event) => event.id);
      const rangeIds = (range.body.events as EventResponse[]).map((event) => event.id);

      expect(minimum.status).toBe(200);
      expect(minimumIds).toContain(inside.id);
      expect(minimumIds).not.toContain(below.id);
      expect(maximum.status).toBe(200);
      expect(maximumIds).toContain(inside.id);
      expect(maximumIds).not.toContain(above.id);
      expect(range.status).toBe(200);
      expect(rangeIds).toContain(inside.id);
      expect(rangeIds).not.toContain(below.id);
      expect(rangeIds).not.toContain(above.id);
    });

    it("combines text, category, date and price filters", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const name = uniqueValue("Combined Filter");
      const venue = uniqueValue("North Hall");
      const category = uniqueValue("combined");
      const target = await createEvent(admin, {
        name,
        venue,
        category,
        startsAt: "2032-08-20T10:00:00.000Z",
        ticketPricePaise: 42000,
      });
      const response = await search(user, {
        name,
        venue,
        category,
        startDate: "2032-08-01T00:00:00.000Z",
        endDate: "2032-08-31T23:59:59.999Z",
        minPricePaise: "40000",
        maxPricePaise: "45000",
      });

      expect(response.status).toBe(200);
      expect((response.body.events as EventResponse[]).map((event) => event.id)).toContain(target.id);
    });

    it.each([
      ["rejects a date without a timezone", { startDate: "2032-08-01T00:00:00" }],
      ["rejects a reversed date range", { startDate: "2032-09-01T00:00:00Z", endDate: "2032-08-01T00:00:00Z" }],
      ["rejects a reversed price range", { minPricePaise: "50000", maxPricePaise: "40000" }],
      ["rejects a decimal paise filter", { minPricePaise: "10.5" }],
      ["rejects a negative paise filter", { maxPricePaise: "-1" }],
    ])("%s", async (_caseName, filters) => {
      const user = await createAuthContext("USER");
      const response = await search(user, filters);

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({ code: expect.any(String), message: expect.any(String) });
    });
  });

  describe("PUT /api/events/:id", () => {
    it("allows an admin to update permitted event details", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set(authorized(admin))
        .send({ name: "Updated event name", venue: "Updated venue" });

      expect(response.status).toBe(200);
      expect(response.body.event).toMatchObject({
        id: event.id,
        name: "Updated event name",
        venue: "Updated venue",
      });
    });

    it("rejects updates by an authenticated USER", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const event = await createEvent(admin);
      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set(authorized(user))
        .send({ name: "Unauthorized update" });

      expect(response.status).toBe(403);
    });

    it("rejects a duplicate eventCode", async () => {
      const admin = await createAuthContext("ADMIN");
      const first = await createEvent(admin);
      const second = await createEvent(admin);
      const response = await request(app)
        .put(`/api/events/${second.id}`)
        .set(authorized(admin))
        .send({ eventCode: first.eventCode });

      expect(response.status).toBe(409);
    });

    it("allows eventCode to change to an unused code", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const newCode = uniqueValue("UPDATED").toUpperCase();
      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set(authorized(admin))
        .send({ eventCode: newCode });

      expect(response.status).toBe(200);
      expect(response.body.event.eventCode).toBe(newCode);
    });

    it.each(["totalSeats", "availableSeats"])(
      "rejects %s in the general update body",
      async (field) => {
        const admin = await createAuthContext("ADMIN");
        const event = await createEvent(admin);
        const response = await request(app)
          .put(`/api/events/${event.id}`)
          .set(authorized(admin))
          .send({ [field]: 1 });

        expect(response.status).toBe(400);
      },
    );

    it("does not update a soft-deleted event", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const deleted = await request(app)
        .delete(`/api/events/${event.id}`)
        .set(authorized(admin));
      expect([200, 204]).toContain(deleted.status);

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set(authorized(admin))
        .send({ name: "Must not change" });

      expect(response.status).toBe(404);
    });
  });

  describe("DELETE /api/events/:id", () => {
    it("soft-deletes an event and preserves its database record and details", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const response = await request(app)
        .delete(`/api/events/${event.id}`)
        .set(authorized(admin));

      expect([200, 204]).toContain(response.status);
      const row = await readEventRow(event.id);
      expect(row).toMatchObject({
        id: event.id,
        eventCode: event.eventCode,
        name: event.name,
        venue: event.venue,
        category: event.category,
        ticketPricePaise: event.ticketPricePaise,
      });
      expect(row?.startsAt.toISOString()).toBe(event.startsAt);
      expect(row?.deletedAt).toBeInstanceOf(Date);
    });

    it("rejects deletion by an authenticated USER", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const event = await createEvent(admin);
      const response = await request(app)
        .delete(`/api/events/${event.id}`)
        .set(authorized(user));

      expect(response.status).toBe(403);
    });

    it("removes a deleted event from listing and search while preserving it", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const event = await createEvent(admin);
      const deleted = await request(app)
        .delete(`/api/events/${event.id}`)
        .set(authorized(admin));
      expect([200, 204]).toContain(deleted.status);

      const list = await request(app).get("/api/events").set(authorized(user));
      const results = await search(user, { name: event.name });
      const row = await readEventRow(event.id);

      expect((list.body.events as EventResponse[]).map((item) => item.id)).not.toContain(event.id);
      expect((results.body.events as EventResponse[]).map((item) => item.id)).not.toContain(event.id);
      expect(row?.eventCode).toBe(event.eventCode);
      expect(row?.name).toBe(event.name);
      expect(row?.deletedAt).toBeInstanceOf(Date);
    });
  });

  describe("POST /api/events/:id/add-seats", () => {
    it("adds seats and increases totalSeats and availableSeats equally", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set(authorized(admin))
        .send({ seats: 7 });

      expect(response.status).toBe(200);
      expect(response.body.event).toMatchObject({
        id: event.id,
        totalSeats: event.totalSeats + 7,
        availableSeats: event.availableSeats + 7,
      });
    });

    it("rejects adding seats by an authenticated USER", async () => {
      const admin = await createAuthContext("ADMIN");
      const user = await createAuthContext("USER");
      const event = await createEvent(admin);
      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set(authorized(user))
        .send({ seats: 5 });

      expect(response.status).toBe(403);
    });

    it.each([0, -1, 1.5])("rejects invalid seat count %s without changing counts", async (seats) => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set(authorized(admin))
        .send({ seats });
      const row = await readEventRow(event.id);

      expect(response.status).toBe(400);
      expect(row).toMatchObject({
        totalSeats: event.totalSeats,
        availableSeats: event.availableSeats,
      });
    });

    it("rejects adding seats to a soft-deleted event", async () => {
      const admin = await createAuthContext("ADMIN");
      const event = await createEvent(admin);
      const deleted = await request(app)
        .delete(`/api/events/${event.id}`)
        .set(authorized(admin));
      expect([200, 204]).toContain(deleted.status);

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set(authorized(admin))
        .send({ seats: 5 });

      expect(response.status).toBe(404);
      const row = await readEventRow(event.id);
      expect(row?.totalSeats).toBe(event.totalSeats);
      expect(row?.availableSeats).toBe(event.availableSeats);
    });
  });
});
