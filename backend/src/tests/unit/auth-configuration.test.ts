import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../../app.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("authentication production configuration diagnostics", () => {
  it("identifies missing JWT_SECRET safely while returning the generic server error", async () => {
    vi.stubEnv("JWT_SECRET", undefined);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: "member@example.test", password: "private-login-password" });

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
        name: "EnvironmentConfigurationError",
        code: "JWT_SECRET_INVALID",
      }),
    );
    const loggedOutput = JSON.stringify(errorLog.mock.calls);
    expect(loggedOutput).not.toContain("JWT_SECRET must be configured");
    expect(loggedOutput).not.toContain("private-login-password");
    expect(response.text).not.toContain("JWT_SECRET");
    expect(response.text).not.toContain("private-login-password");
  });
});
