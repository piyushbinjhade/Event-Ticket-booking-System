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

vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: databaseMocks.adapter }));
vi.mock("../../generated/prisma/client.js", () => ({ PrismaClient: databaseMocks.clientConstructor }));
vi.mock("bcrypt", () => ({ default: { hash: databaseMocks.hash } }));

const confirmation = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP";
const renderDatabaseUrl = "postgresql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking?sslmode=require";
const localDatabaseUrl = "postgresql://admin-user:secret-password@localhost:5432/event_ticket_booking";
const testDatabaseUrl = "postgresql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking_test?sslmode=require";
const adminEmail = "first-admin@example.test";
const adminPassword = "a-long-production-password";
const passwordHash = "mocked-bcrypt-password-hash";

function bootstrapEnvironment(overrides: Record<string, string | undefined> = {}) {
  return {
    NODE_ENV: "production",
    DATABASE_URL: renderDatabaseUrl,
    PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM: confirmation,
    PRODUCTION_ADMIN_EMAIL: adminEmail,
    PRODUCTION_ADMIN_PASSWORD: adminPassword,
    ...overrides,
  };
}

async function loadBootstrapScript() {
  vi.resetModules();
  return import("../../../scripts/bootstrap-production-admin.js");
}

function expectValidator(module: object): asserts module is {
  getValidatedProductionDatabaseUrl: (value: string | undefined) => string;
} {
  if (typeof Reflect.get(module, "getValidatedProductionDatabaseUrl") !== "function") {
    throw new Error("getValidatedProductionDatabaseUrl is not exported.");
  }
}

describe("production admin bootstrap", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    databaseMocks.adapter.mockImplementation(function () { return databaseMocks.adapterInstance; });
    databaseMocks.clientConstructor.mockImplementation(function () { return databaseMocks.prismaClient; });
    databaseMocks.prismaClient.user.findUnique.mockResolvedValue(null);
    databaseMocks.prismaClient.user.create.mockResolvedValue({ id: "admin-id", email: adminEmail, role: "ADMIN" });
    databaseMocks.prismaClient.$disconnect.mockResolvedValue(undefined);
    databaseMocks.hash.mockResolvedValue(passwordHash);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("does not execute or construct Prisma when imported", async () => {
    await loadBootstrapScript();

    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("accepts and preserves a Render PostgreSQL URL for the production database", async () => {
    const script = await loadBootstrapScript();
    expectValidator(script);

    expect(script.getValidatedProductionDatabaseUrl(renderDatabaseUrl)).toBe(renderDatabaseUrl);
  });

  it.each([
    ["localhost", localDatabaseUrl, /DATABASE_URL must target a Render PostgreSQL database/i],
    ["test database", testDatabaseUrl, /DATABASE_URL must not target the test database/i],
    ["non-Render remote host", "postgresql://user:password@db.example.test:5432/event_ticket_booking", /DATABASE_URL must target a Render PostgreSQL database/i],
    ["malformed URL", "not-a-database-url", /DATABASE_URL must be a valid PostgreSQL URL/i],
    ["non-PostgreSQL protocol", "mysql://user:password@db.example.test:5432/event_ticket_booking", /DATABASE_URL must be a valid PostgreSQL URL/i],
    ["host override", `${renderDatabaseUrl}&host=remote.example`, /DATABASE_URL query parameters are not allowed/i],
    ["duplicate query parameters", `${renderDatabaseUrl}&sslmode=require`, /DATABASE_URL query parameters are not allowed/i],
  ])("rejects an unsafe %s target before constructing Prisma", async (_case, databaseUrl, expectedError) => {
    const script = await loadBootstrapScript();
    expectValidator(script);

    expect(() => script.getValidatedProductionDatabaseUrl(databaseUrl)).toThrow(expectedError);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("does not expose URL credentials in a validation error", async () => {
    const script = await loadBootstrapScript();
    expectValidator(script);
    const unsafeUrl = "postgresql://private-user:private-password@remote.example:5432/event_ticket_booking";

    try {
      script.getValidatedProductionDatabaseUrl(unsafeUrl);
      throw new Error("Expected validation to reject a non-Render host.");
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toMatch(/DATABASE_URL must target a Render PostgreSQL database/i);
      expect((error as Error).message).not.toContain("private-user");
      expect((error as Error).message).not.toContain("private-password");
      expect((error as Error).message).not.toContain(unsafeUrl);
    }
  });

  it.each([
    ["missing", undefined],
    ["incorrect", "YES"],
  ])("requires explicit production confirmation when it is %s", async (_case, confirm) => {
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment({ PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM: confirm })))
      .rejects.toThrow(/confirm/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("requires DATABASE_URL explicitly instead of falling back to another environment variable", async () => {
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment({
      DATABASE_URL: undefined,
      TEST_DATABASE_URL: renderDatabaseUrl,
    }))).rejects.toThrow(/DATABASE_URL is required/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("requires the production runtime environment", async () => {
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment({ NODE_ENV: "development" })))
      .rejects.toThrow(/NODE_ENV must be set to production/i);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
  });

  it.each([
    ["email", { PRODUCTION_ADMIN_EMAIL: undefined }, /PRODUCTION_ADMIN_EMAIL is required/i],
    ["password", { PRODUCTION_ADMIN_PASSWORD: undefined }, /PRODUCTION_ADMIN_PASSWORD is required/i],
  ])("requires an admin %s before constructing Prisma", async (_field, overrides, expectedError) => {
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment(overrides))).rejects.toThrow(expectedError);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid email", { PRODUCTION_ADMIN_EMAIL: "not-an-email" }, /PRODUCTION_ADMIN_EMAIL must be a valid email/i],
    ["short password", { PRODUCTION_ADMIN_PASSWORD: "short" }, /PRODUCTION_ADMIN_PASSWORD must be at least 8 characters/i],
  ])("rejects an %s before constructing Prisma", async (_case, overrides, expectedError) => {
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment(overrides))).rejects.toThrow(expectedError);
    expect(databaseMocks.adapter).not.toHaveBeenCalled();
    expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
  });

  it("creates a normalized ADMIN using bcrypt without logging credentials and disconnects", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await bootstrapProductionAdmin(bootstrapEnvironment({ PRODUCTION_ADMIN_EMAIL: ` ${adminEmail.toUpperCase()} ` }));

    expect(databaseMocks.adapter).toHaveBeenCalledWith({ connectionString: renderDatabaseUrl });
    expect(databaseMocks.prismaClient.user.findUnique).toHaveBeenCalledWith({ where: { email: adminEmail } });
    expect(databaseMocks.hash).toHaveBeenCalledWith(adminPassword, 12);
    expect(databaseMocks.prismaClient.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: { email: adminEmail, passwordHash, role: "ADMIN" },
    }));
    expect(databaseMocks.prismaClient.user.update).not.toHaveBeenCalled();
    expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
    const output = JSON.stringify(log.mock.calls);
    expect(output).not.toContain(adminPassword);
    expect(output).not.toContain(passwordHash);
    expect(output).not.toContain("secret-password");
  });

  it("refuses an existing account without changing it and disconnects", async () => {
    const existingUser = { id: "existing-id", email: adminEmail, role: "USER", passwordHash: "existing-hash" };
    databaseMocks.prismaClient.user.findUnique.mockResolvedValue(existingUser);
    const { bootstrapProductionAdmin } = await loadBootstrapScript();

    await expect(bootstrapProductionAdmin(bootstrapEnvironment())).rejects.toThrow(/already exists/i);

    expect(databaseMocks.prismaClient.user.create).not.toHaveBeenCalled();
    expect(databaseMocks.prismaClient.user.update).not.toHaveBeenCalled();
    expect(databaseMocks.hash).not.toHaveBeenCalled();
    expect(existingUser).toEqual({ id: "existing-id", email: adminEmail, role: "USER", passwordHash: "existing-hash" });
    expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
  });
});
