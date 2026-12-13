import { beforeEach, describe, expect, it, vi } from "vitest";

const serverMocks = vi.hoisted(() => ({
  listen: vi.fn(),
  configuredPort: 4312,
}));

vi.mock("../../app.js", () => ({
  app: { listen: serverMocks.listen },
}));

vi.mock("../../config/env.js", () => ({
  env: { port: serverMocks.configuredPort },
}));

describe("server startup configuration", () => {
  beforeEach(() => {
    serverMocks.listen.mockClear();
    vi.resetModules();
  });

  it("starts the app using the centralized validated port", async () => {
    vi.stubEnv("PORT", "5432");

    await import("../../server.js");

    expect(serverMocks.listen).toHaveBeenCalledWith(
      serverMocks.configuredPort,
      "0.0.0.0",
      expect.any(Function),
    );
  });
});
