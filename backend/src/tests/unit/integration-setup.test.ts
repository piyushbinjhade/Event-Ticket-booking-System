import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseMocks = vi.hoisted(() => ({
  adapter: vi.fn(),
  client: vi.fn(),
  adapterInstance: { kind: "mock-adapter" },
  prismaInstance: {
    $executeRaw: vi.fn(),
    $executeRawUnsafe: vi.fn(),
    $disconnect: vi.fn(),
  },
}));

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: databaseMocks.adapter,
}));

vi.mock("../../generated/prisma/client.js", () => ({
  PrismaClient: databaseMocks.client,
}));

async function loadIntegrationSetup() {
  vi.resetModules();
  return import("../integration/setup.js");
}

describe("integration test database setup", () => {
  beforeEach(() => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("TEST_DATABASE_URL", undefined);
    vi.resetModules();
    vi.clearAllMocks();
    databaseMocks.adapter.mockImplementation(function () {
      return databaseMocks.adapterInstance;
    });
    databaseMocks.client.mockImplementation(function () {
      return databaseMocks.prismaInstance;
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("requires TEST_DATABASE_URL explicitly", async () => {
    await expect(loadIntegrationSetup()).rejects.toThrow(/TEST_DATABASE_URL/);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.client).not.toHaveBeenCalled();
  });

  it("does not fall back to DATABASE_URL when TEST_DATABASE_URL is missing", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://unit-user:unit-secret@localhost:5432/event_ticket_booking",
    );

    await expect(loadIntegrationSetup()).rejects.toThrow(/TEST_DATABASE_URL/);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.client).not.toHaveBeenCalled();
  });

  it("still fails when DATABASE_URL targets development but test URL is absent", async () => {
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://unit-user:unit-secret@localhost:5432/event_ticket_booking",
    );

    await expect(loadIntegrationSetup()).rejects.toThrow(/TEST_DATABASE_URL/);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.client).not.toHaveBeenCalled();
  });

  it("validates the test URL before constructing the adapter or Prisma client", async () => {
    vi.stubEnv(
      "TEST_DATABASE_URL",
      "postgresql://unit-user:unit-secret@remote.example:5432/event_ticket_booking_test",
    );

    await expect(loadIntegrationSetup()).rejects.toThrow(/allowed local host/);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.client).not.toHaveBeenCalled();
  });

  it("uses the validated TEST_DATABASE_URL for Prisma's PostgreSQL adapter", async () => {
    const testUrl =
      "postgresql://unit-user:unit-secret@127.0.0.1:5432/event_ticket_booking_test";
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://unit-user:unit-secret@localhost:5432/event_ticket_booking",
    );
    vi.stubEnv("TEST_DATABASE_URL", testUrl);

    await loadIntegrationSetup();

    expect(databaseMocks.adapter).toHaveBeenCalledWith({
      connectionString: testUrl,
    });
    expect(databaseMocks.client).toHaveBeenCalledWith({
      adapter: databaseMocks.adapterInstance,
    });
  });

  it("does not clean the database or run a migration reset during setup", async () => {
    vi.stubEnv(
      "TEST_DATABASE_URL",
      "postgresql://unit-user:unit-secret@localhost:5432/event_ticket_booking_test",
    );

    await loadIntegrationSetup();

    expect(databaseMocks.prismaInstance.$executeRaw).not.toHaveBeenCalled();
    expect(databaseMocks.prismaInstance.$executeRawUnsafe).not.toHaveBeenCalled();
    expect(databaseMocks.prismaInstance.$disconnect).not.toHaveBeenCalled();
  });
});
