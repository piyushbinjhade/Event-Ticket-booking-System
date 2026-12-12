import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../app.js";
import { testPrisma } from "./setup.js";

const validPassword = "Secure-Password-42!";

function uniqueEmail(): string {
  return `auth-${randomUUID()}@example.test`;
}

async function register(email: string, password = validPassword) {
  return request(app).post("/api/auth/register").send({ email, password });
}

async function login(email: string, password: string) {
  return request(app).post("/api/auth/login").send({ email, password });
}

function expectPasswordNotExposed(body: unknown, password: string): void {
  const serialized = JSON.stringify(body);

  expect(serialized).not.toContain(password);
  expect(serialized).not.toContain("passwordHash");
  expect(serialized).not.toContain('"password"');
}

describe("authentication API", () => {
  beforeAll(async () => {
    const rows = await testPrisma.$queryRaw<
      Array<{ database_name: string }>
    >`SELECT current_database() AS database_name`;

    expect(rows[0]?.database_name).toBe("event_ticket_booking_test");
  });

  afterAll(async () => {
    await testPrisma.$disconnect();
  });

  describe("POST /api/auth/register", () => {
    it("registers a user successfully", async () => {
      const email = uniqueEmail();
      const response = await register(email);

      expect(response.status).toBe(201);
      expect(response.body.user).toMatchObject({ email, role: "USER" });
      expect(response.body.user.id).toEqual(expect.any(String));
    });

    it("rejects a duplicate email", async () => {
      const email = uniqueEmail();
      const first = await register(email);
      const duplicate = await register(email);

      expect(first.status).toBe(201);
      expect(duplicate.status).toBe(409);
    });

    it("rejects an invalid email", async () => {
      const response = await register("not-an-email");

      expect(response.status).toBe(400);
    });

    it("rejects a password that does not meet the minimum length", async () => {
      const response = await register(uniqueEmail(), "short");

      expect(response.status).toBe(400);
    });

    it("never returns the submitted password or a password hash", async () => {
      const response = await register(uniqueEmail());

      expect(response.status).toBe(201);
      expectPasswordNotExposed(response.body, validPassword);
    });

    it("always assigns USER and does not allow a client to assign ADMIN", async () => {
      const normalRegistration = await register(uniqueEmail());
      expect(normalRegistration.status).toBe(201);
      expect(normalRegistration.body.user.role).toBe("USER");

      const elevatedRegistration = await request(app)
        .post("/api/auth/register")
        .send({ email: uniqueEmail(), password: validPassword, role: "ADMIN" });

      expect([201, 400]).toContain(elevatedRegistration.status);
      if (elevatedRegistration.status === 201) {
        expect(elevatedRegistration.body.user.role).toBe("USER");
      }
    });
  });

  describe("POST /api/auth/login", () => {
    it("logs in with valid credentials and returns a JWT without a password hash", async () => {
      const email = uniqueEmail();
      const registration = await register(email);
      expect(registration.status).toBe(201);

      const response = await login(email, validPassword);

      expect(response.status).toBe(200);
      expect(response.body.token).toEqual(expect.any(String));
      expect(response.body.token.split(".")).toHaveLength(3);
      expect(response.body.user).toMatchObject({ email, role: "USER" });
      expectPasswordNotExposed(response.body, validPassword);
    });

    it("rejects an incorrect password", async () => {
      const email = uniqueEmail();
      const registration = await register(email);
      expect(registration.status).toBe(201);

      const response = await login(email, "Incorrect-Password-99!");

      expect(response.status).toBe(401);
      expect(response.body.error.message).toBe("Invalid email or password");
    });

    it("rejects an unknown email", async () => {
      const response = await login(uniqueEmail(), validPassword);

      expect(response.status).toBe(401);
      expect(response.body.error.message).toBe("Invalid email or password");
    });

    it("uses the same generic response for an unknown email and wrong password", async () => {
      const email = uniqueEmail();
      const registration = await register(email);
      expect(registration.status).toBe(201);

      const wrongPassword = await login(email, "Incorrect-Password-99!");
      const unknownEmail = await login(uniqueEmail(), validPassword);

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });

    it("rejects an invalid login request", async () => {
      const response = await request(app)
        .post("/api/auth/login")
        .send({ email: "not-an-email", password: "" });

      expect(response.status).toBe(400);
    });
  });
});
