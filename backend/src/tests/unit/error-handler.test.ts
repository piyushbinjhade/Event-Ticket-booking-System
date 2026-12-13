import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../../middleware/error-handler.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("error handler diagnostics", () => {
  it("logs safe error classification while keeping internal details out of the response", async () => {
    const internalError = Object.assign(
      new Error("DATABASE_URL=private-url JWT_SECRET=private-secret"),
      { name: "PrismaClientInitializationError", code: "P1001" },
    );
    const app = express();
    app.get("/api/auth/login", (_request, _response, next) => next(internalError));
    app.use(errorHandler);

    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await request(app).get("/api/auth/login");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
      },
    });
    expect(errorLog).toHaveBeenCalledWith(
      "Unhandled API error",
      expect.objectContaining({
        name: "PrismaClientInitializationError",
        code: "P1001",
      }),
    );
    const loggedOutput = JSON.stringify(errorLog.mock.calls);
    expect(loggedOutput).not.toContain("private-url");
    expect(loggedOutput).not.toContain("private-secret");
    expect(response.text).not.toContain("DATABASE_URL");
    expect(response.text).not.toContain("JWT_SECRET");
  });
});
