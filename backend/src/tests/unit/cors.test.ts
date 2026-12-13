import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";

const frontendOrigin = "http://localhost:5173";
const testJwtSecret = "cors-test-secret-with-at-least-32-characters";

beforeEach(() => {
  vi.stubEnv("JWT_SECRET", testJwtSecret);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("CORS", () => {
  it("preserves the localhost frontend origin in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("FRONTEND_ORIGIN", "");

    const response = await request(app)
      .get("/health")
      .set("Origin", frontendOrigin);

    expect(response.headers["access-control-allow-origin"]).toBe(frontendOrigin);
  });

  it("allows only the configured exact frontend origin in production", async () => {
    const productionOrigin = "https://tickets.example.test";
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FRONTEND_ORIGIN", productionOrigin);

    const allowedResponse = await request(app)
      .get("/health")
      .set("Origin", productionOrigin);
    const rejectedResponse = await request(app)
      .get("/health")
      .set("Origin", frontendOrigin);

    expect(allowedResponse.headers["access-control-allow-origin"]).toBe(productionOrigin);
    expect(rejectedResponse.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("fails closed when production FRONTEND_ORIGIN is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FRONTEND_ORIGIN", "");

    const response = await request(app)
      .get("/health")
      .set("Origin", frontendOrigin);

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("fails closed when production FRONTEND_ORIGIN is invalid or wildcard", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FRONTEND_ORIGIN", "*");

    const response = await request(app)
      .get("/health")
      .set("Origin", frontendOrigin);

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows the local frontend origin without changing the health response", async () => {
    const response = await request(app)
      .get("/health")
      .set("Origin", frontendOrigin);

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBe(frontendOrigin);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("accepts the JSON POST preflight and permits POST plus required request headers", async () => {
    const response = await request(app)
      .options("/api/auth/register")
      .set("Origin", frontendOrigin)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type,authorization");

    expect(response.status).toBe(204);
    expect(response.headers["access-control-allow-origin"]).toBe(frontendOrigin);
    expect(response.headers["access-control-allow-methods"])
      .toMatch(/(?:^|,)\s*POST\s*(?:,|$)/i);
    const allowedHeaders = response.headers["access-control-allow-headers"] as string;
    expect(allowedHeaders).toMatch(/(?:^|,)\s*content-type\s*(?:,|$)/i);
    expect(allowedHeaders).toMatch(/(?:^|,)\s*authorization\s*(?:,|$)/i);
  });

  it("allows an authenticated API request to carry Authorization and keeps API authorization behavior", async () => {
    const token = jwt.sign(
      { email: "cors-user@example.test", role: "USER" },
      testJwtSecret,
      { subject: "cors-test-user", algorithm: "HS256" },
    );
    const response = await request(app)
      .post("/api/events")
      .set("Origin", frontendOrigin)
      .set("Authorization", `Bearer ${token}`)
      .send({});

    expect(response.status).toBe(403);
    expect(response.headers["access-control-allow-origin"]).toBe(frontendOrigin);
    expect(response.body.error).toMatchObject({ code: "FORBIDDEN" });
  });

  it("does not allow an unapproved origin", async () => {
    const response = await request(app)
      .get("/health")
      .set("Origin", "https://unapproved.example");

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("preserves the existing health response without an Origin header", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  it("preserves the unauthenticated API response", async () => {
    const response = await request(app)
      .get("/api/events")
      .set("Origin", frontendOrigin);

    expect(response.status).toBe(401);
    expect(response.body.error).toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
