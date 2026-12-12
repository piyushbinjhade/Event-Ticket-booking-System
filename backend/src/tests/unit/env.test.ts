import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("backend environment configuration", () => {
  it("defaults PORT to 3000 when it is not set", async () => {
    vi.stubEnv("PORT", undefined);
    vi.resetModules();

    const { env } = await import("../../config/env.js");

    expect(env.port).toBe(3000);
  });

  it("parses a valid integer port", async () => {
    vi.stubEnv("PORT", "4312");
    vi.resetModules();

    const { env } = await import("../../config/env.js");

    expect(env.port).toBe(4312);
  });

  it.each(["not-a-number", "0", "65536", "4312.5"])(
    "rejects invalid PORT value %s",
    async (port) => {
      vi.stubEnv("PORT", port);
      vi.resetModules();

      await expect(import("../../config/env.js")).rejects.toThrow(/PORT/);
    },
  );
});
