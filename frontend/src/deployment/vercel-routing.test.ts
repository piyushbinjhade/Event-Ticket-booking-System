import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Vercel SPA routing", () => {
  it("rewrites direct frontend routes to the Vite entry point", () => {
    const config: unknown = JSON.parse(
      readFileSync("vercel.json", "utf8"),
    );

    expect(config).toEqual({
      rewrites: [{ source: "/(.*)", destination: "/index.html" }],
    });
  });
});
