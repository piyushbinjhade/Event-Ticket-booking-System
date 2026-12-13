import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMocks = vi.hoisted(() => ({
  adapter: vi.fn(),
  client: vi.fn(),
  adapterInstance: { kind: "mock-postgres-adapter" },
  clientInstance: { kind: "mock-prisma-client" },
}));

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: prismaMocks.adapter,
}));

vi.mock("../../generated/prisma/client.js", () => ({
  PrismaClient: prismaMocks.client,
}));

const globalWithPrisma = globalThis as typeof globalThis & { prisma?: unknown };
let previousGlobalPrisma: unknown;

beforeEach(() => {
  previousGlobalPrisma = globalWithPrisma.prisma;
  delete globalWithPrisma.prisma;
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("DATABASE_URL", "postgresql://test-user:test-password@db.example.test:5432/event_ticket_booking");
  prismaMocks.adapter.mockImplementation(function () {
    return prismaMocks.adapterInstance;
  });
  prismaMocks.client.mockImplementation(function () {
    return prismaMocks.clientInstance;
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  if (previousGlobalPrisma === undefined) {
    delete globalWithPrisma.prisma;
  } else {
    globalWithPrisma.prisma = previousGlobalPrisma;
  }
});

describe("production Prisma client lifecycle", () => {
  it("reuses one Prisma client and adapter across production database access", async () => {
    const { getPrismaClient } = await import("../../db/prisma.js");

    const firstClient = getPrismaClient();
    const secondClient = getPrismaClient();

    expect(firstClient).toBe(secondClient);
    expect(prismaMocks.adapter).toHaveBeenCalledOnce();
    expect(prismaMocks.client).toHaveBeenCalledOnce();
  });
});
