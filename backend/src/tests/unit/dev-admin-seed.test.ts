import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseMocks = vi.hoisted(() => ({
  adapter: vi.fn(),
  clientConstructor: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  disconnect: vi.fn(),
  hash: vi.fn(),
  adapterInstance: { kind: "mock-postgres-adapter" },
  prismaClient: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $disconnect: vi.fn(),
  },
}));

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: databaseMocks.adapter,
}));

vi.mock("../../generated/prisma/client.js", () => ({
  PrismaClient: databaseMocks.clientConstructor,
}));

vi.mock("bcrypt", () => ({
  default: { hash: databaseMocks.hash },
}));

const localDatabaseUrl = "postgresql://seed-user:seed-password@localhost:5432/event_ticket_booking";
const testDatabaseUrl = "postgresql://test-user:test-password@localhost:5432/event_ticket_booking_test";
const adminEmail = "local-admin@example.test";
const adminPassword = "local-admin-password-that-is-never-logged";
const passwordHash = "mocked-bcrypt-password-hash";

function seedEnvironment(overrides: Record<string, string | undefined> = {}) {
  return {
    DATABASE_URL: localDatabaseUrl,
    DEV_ADMIN_EMAIL: adminEmail,
    DEV_ADMIN_PASSWORD: adminPassword,
    ...overrides,
  };
}

async function loadSeedScript() {
  vi.resetModules();
  return import("../../../scripts/seed-development-admin.js");
}

function expectUrlValidator(module: object): asserts module is {
  getValidatedDevelopmentDatabaseUrl: (value: string | undefined) => string;
} {
  if (typeof Reflect.get(module, "getValidatedDevelopmentDatabaseUrl") !== "function") {
    throw new Error("getValidatedDevelopmentDatabaseUrl is not exported.");
  }
}

describe("development admin seed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    databaseMocks.adapter.mockImplementation(function () {
      return databaseMocks.adapterInstance;
    });
    databaseMocks.clientConstructor.mockImplementation(function () {
      return databaseMocks.prismaClient;
    });
    databaseMocks.prismaClient.user.findUnique.mockResolvedValue(null);
    databaseMocks.prismaClient.user.create.mockResolvedValue({
      id: "new-local-admin-id",
      email: adminEmail,
      role: "ADMIN",
    });
    databaseMocks.hash.mockResolvedValue(passwordHash);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  describe("exported development database URL validator", () => {
    it("accepts and preserves a supported local development URL", async () => {
      const seedModule = await loadSeedScript();
      expectUrlValidator(seedModule);

      expect(seedModule.getValidatedDevelopmentDatabaseUrl(localDatabaseUrl)).toBe(localDatabaseUrl);
    });

    it.each([
      ["remote host override", `${localDatabaseUrl}?host=remote.example`],
      ["duplicate query parameters", `${localDatabaseUrl}?schema=public&schema=public`],
      ["unsupported query parameters", `${localDatabaseUrl}?sslmode=require`],
      ["incorrect database name", localDatabaseUrl.replace("event_ticket_booking", "event_ticket_booking_test")],
      ["remote host", "postgresql://seed-user:seed-password@db.example.test:5432/event_ticket_booking"],
    ])("rejects %s", async (_case, databaseUrl) => {
      const seedModule = await loadSeedScript();
      expectUrlValidator(seedModule);

      expect(() => seedModule.getValidatedDevelopmentDatabaseUrl(databaseUrl)).toThrow();
    });

    it("does not include URL credentials in validation errors", async () => {
      const seedModule = await loadSeedScript();
      expectUrlValidator(seedModule);
      const unsafeUrl = "postgresql://private-user:private-password@remote.example:5432/event_ticket_booking";

      try {
        seedModule.getValidatedDevelopmentDatabaseUrl(unsafeUrl);
        throw new Error("Expected URL validation to reject the remote host.");
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).message).not.toContain("private-user");
        expect((error as Error).message).not.toContain("private-password");
        expect((error as Error).message).not.toContain(unsafeUrl);
      }
    });
  });

  it.each([
    ["missing", undefined, /DATABASE_URL is required/i],
    ["malformed", "not-a-postgresql-url", /DATABASE_URL must be a valid PostgreSQL URL/i],
    ["wrong protocol", "mysql://seed-user:seed-password@localhost:5432/event_ticket_booking", /DATABASE_URL must use PostgreSQL/i],
    ["remote host", "postgresql://seed-user:seed-password@db.example.test:5432/event_ticket_booking", /DATABASE_URL host must be localhost or 127\.0\.0\.1/i],
    ["development host alias not allowed", "postgresql://seed-user:seed-password@devbox:5432/event_ticket_booking", /DATABASE_URL host must be localhost or 127\.0\.0\.1/i],
    ["wrong database", testDatabaseUrl, /DATABASE_URL database must be event_ticket_booking/i],
  ])("rejects a %s DATABASE_URL with its specific safe error before constructing a database client", async (_case, databaseUrl, expectedError) => {
    const { seedDevelopmentAdmin } = await loadSeedScript();
    const environment = seedEnvironment({
      DATABASE_URL: databaseUrl,
      TEST_DATABASE_URL: testDatabaseUrl,
    });

    await expect(seedDevelopmentAdmin(environment)).rejects.toThrow(expectedError);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("does not fall back to TEST_DATABASE_URL when DATABASE_URL is missing", async () => {
    const { seedDevelopmentAdmin } = await loadSeedScript();

    await expect(seedDevelopmentAdmin(seedEnvironment({
      DATABASE_URL: undefined,
      TEST_DATABASE_URL: testDatabaseUrl,
    }))).rejects.toThrow(/DATABASE_URL is required/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it.each([
    ["email", { DEV_ADMIN_EMAIL: undefined }, /DEV_ADMIN_EMAIL is required/i],
    ["password", { DEV_ADMIN_PASSWORD: undefined }, /DEV_ADMIN_PASSWORD is required/i],
  ])("requires a dedicated admin %s before constructing a database client", async (_field, override, expectedError) => {
    const { seedDevelopmentAdmin } = await loadSeedScript();

    await expect(seedDevelopmentAdmin(seedEnvironment(override))).rejects.toThrow(expectedError);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it.each(["localhost", "127.0.0.1"])("creates a new ADMIN using a validated local database on %s", async (host) => {
    const { seedDevelopmentAdmin } = await loadSeedScript();
    const databaseUrl = `postgresql://seed-user:seed-password@${host}:5432/event_ticket_booking`;

    await seedDevelopmentAdmin(seedEnvironment({ DATABASE_URL: databaseUrl }));

    expect(databaseMocks.adapter).toHaveBeenCalledWith({ connectionString: databaseUrl });
    expect(databaseMocks.clientConstructor).toHaveBeenCalledWith({ adapter: databaseMocks.adapterInstance });
    expect(databaseMocks.prismaClient.user.findUnique).toHaveBeenCalledWith({ where: { email: adminEmail } });
    expect(databaseMocks.hash).toHaveBeenCalledWith(adminPassword, expect.any(Number));
    expect(databaseMocks.prismaClient.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { email: adminEmail, passwordHash, role: "ADMIN" },
    }));
    expect(databaseMocks.prismaClient.user.update).not.toHaveBeenCalled();
  });

  it.each([
    ["remote host override", "host=remote.example"],
    ["loopback host override", "host=127.0.0.1"],
    ["multiple host overrides", "host=localhost&host=remote.example"],
  ])("rejects a DATABASE_URL with a %s", async (_case, query) => {
    const { seedDevelopmentAdmin } = await loadSeedScript();
    const databaseUrl = `${localDatabaseUrl}?${query}`;

    await expect(seedDevelopmentAdmin(seedEnvironment({ DATABASE_URL: databaseUrl })))
      .rejects.toThrow(/DATABASE_URL query parameters are not allowed/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("supports the Prisma schema=public query parameter without rewriting the URL", async () => {
    const { seedDevelopmentAdmin } = await loadSeedScript();
    const databaseUrl = `${localDatabaseUrl}?schema=public`;

    await seedDevelopmentAdmin(seedEnvironment({ DATABASE_URL: databaseUrl }));

    expect(databaseMocks.adapter).toHaveBeenCalledWith({ connectionString: databaseUrl });
    expect(databaseMocks.clientConstructor).toHaveBeenCalledWith({ adapter: databaseMocks.adapterInstance });
    expect(databaseMocks.prismaClient.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { email: adminEmail, passwordHash, role: "ADMIN" },
    }));
  });

  it("rejects query parameters other than the supported Prisma schema", async () => {
    const { seedDevelopmentAdmin } = await loadSeedScript();
    const databaseUrl = `${localDatabaseUrl}?sslmode=require`;

    await expect(seedDevelopmentAdmin(seedEnvironment({ DATABASE_URL: databaseUrl })))
      .rejects.toThrow(/DATABASE_URL query parameters are not allowed/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("leaves an existing account's role and password unchanged", async () => {
    const existingUser = {
      id: "existing-user-id",
      email: adminEmail,
      role: "USER",
      passwordHash: "existing-password-hash",
    };
    databaseMocks.prismaClient.user.findUnique.mockResolvedValue(existingUser);
    const { seedDevelopmentAdmin } = await loadSeedScript();

    await expect(seedDevelopmentAdmin(seedEnvironment())).rejects.toThrow(/already exists/i);

    expect(existingUser).toEqual({
      id: "existing-user-id",
      email: adminEmail,
      role: "USER",
      passwordHash: "existing-password-hash",
    });
    expect(databaseMocks.prismaClient.user.create).not.toHaveBeenCalled();
    expect(databaseMocks.prismaClient.user.update).not.toHaveBeenCalled();
    expect(databaseMocks.hash).not.toHaveBeenCalled();
  });

  it("does not print credentials, hashes, or secrets", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const { seedDevelopmentAdmin } = await loadSeedScript();

    await seedDevelopmentAdmin(seedEnvironment());

    const output = JSON.stringify([...log.mock.calls, ...info.mock.calls]);
    expect(output).not.toContain(adminPassword);
    expect(output).not.toContain(passwordHash);
    expect(output).not.toContain("seed-password");
    expect(output).not.toContain("JWT_SECRET");
  });
});
