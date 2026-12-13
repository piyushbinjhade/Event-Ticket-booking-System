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

type UrlDiagnosticFlags = {
  databaseUrlPresent: boolean;
  hasSurroundingWhitespace: boolean;
  hasPostgresScheme: boolean;
  urlParsingSucceeded: boolean;
  hasPostgresProtocol: boolean;
  hasRenderHostnameSuffix: boolean;
  hasValidDatabaseName: boolean;
  hasValidDatabaseNameEncoding: boolean;
  portValid: boolean;
  queryParametersAllowed: boolean;
  hasDuplicateQueryParameters: boolean;
  hasUrlFragment: boolean;
  validationSucceeded: boolean;
};

const validUrlDiagnosticFlags: UrlDiagnosticFlags = {
  databaseUrlPresent: true,
  hasSurroundingWhitespace: false,
  hasPostgresScheme: true,
  urlParsingSucceeded: true,
  hasPostgresProtocol: true,
  hasRenderHostnameSuffix: true,
  hasValidDatabaseName: true,
  hasValidDatabaseNameEncoding: true,
  portValid: true,
  queryParametersAllowed: true,
  hasDuplicateQueryParameters: false,
  hasUrlFragment: false,
  validationSucceeded: true,
};

function diagnosticFlags(overrides: Partial<UrlDiagnosticFlags>): UrlDiagnosticFlags {
  return { ...validUrlDiagnosticFlags, ...overrides };
}

const completeUrlDiagnosticCases: Array<{
  label: string;
  databaseUrl: string;
  flags: UrlDiagnosticFlags;
}> = [
  {
    label: "malformed syntax",
    databaseUrl: "not-a-postgresql-url",
    flags: diagnosticFlags({
      hasPostgresScheme: false,
      urlParsingSucceeded: false,
      hasPostgresProtocol: false,
      hasRenderHostnameSuffix: false,
      hasValidDatabaseName: false,
      hasValidDatabaseNameEncoding: false,
      portValid: false,
      queryParametersAllowed: false,
      validationSucceeded: false,
    }),
  },
  {
    label: "rejected protocol",
    databaseUrl: "mysql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking",
    flags: diagnosticFlags({ hasPostgresScheme: false, hasPostgresProtocol: false, validationSucceeded: false }),
  },
  {
    label: "rejected hostname",
    databaseUrl: "postgres://admin-user:secret-password@database.example.test:5432/event_ticket_booking",
    flags: diagnosticFlags({ hasRenderHostnameSuffix: false, validationSucceeded: false }),
  },
  {
    label: "test database name",
    databaseUrl: testDatabaseUrl,
    flags: diagnosticFlags({ hasValidDatabaseName: false, validationSucceeded: false }),
  },
  {
    label: "malformed database-name encoding",
    databaseUrl: "postgres://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event%ZZname?sslmode=require",
    flags: diagnosticFlags({ hasValidDatabaseName: false, hasValidDatabaseNameEncoding: false, validationSucceeded: false }),
  },
  {
    label: "out-of-range port",
    databaseUrl: "postgres://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:65536/event_ticket_booking?sslmode=require",
    flags: diagnosticFlags({
      urlParsingSucceeded: false,
      hasRenderHostnameSuffix: false,
      hasValidDatabaseName: false,
      hasValidDatabaseNameEncoding: false,
      portValid: false,
      queryParametersAllowed: false,
      validationSucceeded: false,
    }),
  },
  {
    label: "unsupported query parameter",
    databaseUrl: `${renderDatabaseUrl}&application_name=bootstrap`,
    flags: diagnosticFlags({ queryParametersAllowed: false, validationSucceeded: false }),
  },
  {
    label: "duplicate query parameter",
    databaseUrl: `${renderDatabaseUrl}&sslmode=require`,
    flags: diagnosticFlags({ queryParametersAllowed: false, hasDuplicateQueryParameters: true, validationSucceeded: false }),
  },
  {
    label: "URL fragment",
    databaseUrl: `${renderDatabaseUrl}#fragment`,
    flags: diagnosticFlags({ hasUrlFragment: true, validationSucceeded: false }),
  },
  {
    label: "surrounding whitespace",
    databaseUrl: ` ${renderDatabaseUrl} `,
    flags: diagnosticFlags({ hasSurroundingWhitespace: true, hasPostgresScheme: false, validationSucceeded: false }),
  },
];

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

async function runBootstrapDiagnostics(environment: Record<string, string | undefined>): Promise<boolean> {
  const script = await loadBootstrapScript();
  const candidate: unknown = Reflect.get(script, "runProductionAdminBootstrap");
  if (typeof candidate !== "function") {
    throw new Error("runProductionAdminBootstrap is not exported.");
  }
  const runner = candidate as (input: Record<string, string | undefined>) => Promise<boolean>;
  return runner(environment);
}

async function expectSafeDiagnostic(
  environment: Record<string, string | undefined>,
  expectedMessage: string,
) {
  const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

  await runBootstrapDiagnostics(environment);

  expect(errorLog).toHaveBeenCalledWith(expectedMessage);
  const output = JSON.stringify(errorLog.mock.calls);
  expect(output).not.toContain(renderDatabaseUrl);
  expect(output).not.toContain(adminEmail);
  expect(output).not.toContain(adminPassword);
  expect(output).not.toContain(passwordHash);
  expect(output).not.toContain("secret-password");
}

async function expectUrlStructureDiagnostic(value: string, expected: UrlDiagnosticFlags): Promise<void> {
  vi.stubEnv("DATABASE_URL", value);
  vi.stubEnv("TEST_DATABASE_URL", renderDatabaseUrl);
  const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
  const script = await loadBootstrapScript();
  expectEnvironmentUrlDiagnostic(script);
  expectValidator(script);

  expect(script.reportDatabaseUrlDiagnostic()).toBe(expected.validationSucceeded);

  expect(log).toHaveBeenCalledWith(JSON.stringify(expected));
  const output = JSON.stringify(log.mock.calls);
  expect(output).not.toContain("admin-user");
  expect(output).not.toContain("secret-password");
  expect(output).not.toContain("render.com");
  expect(output).not.toContain("event_ticket_booking");
  expect(output).not.toContain(value);
  expect(databaseMocks.adapter).not.toHaveBeenCalled();
  expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();

  if (expected.validationSucceeded) {
    expect(script.getValidatedProductionDatabaseUrl(value)).toBe(value);
  } else {
    expect(() => script.getValidatedProductionDatabaseUrl(value)).toThrow();
  }
}

function expectEnvironmentUrlDiagnostic(module: object): asserts module is {
  reportDatabaseUrlDiagnostic: () => boolean;
} {
  if (typeof Reflect.get(module, "reportDatabaseUrlDiagnostic") !== "function") {
    throw new Error("reportDatabaseUrlDiagnostic is not exported.");
  }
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
    vi.unstubAllEnvs();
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

  it("accepts the Render External Database URL form using postgres and sslmode=require", async () => {
    const script = await loadBootstrapScript();
    expectValidator(script);
    const externalUrl = "postgres://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking?sslmode=require";

    expect(script.getValidatedProductionDatabaseUrl(externalUrl)).toBe(externalUrl);
  });

  it.each([
    ["schema=public", `${renderDatabaseUrl}&schema=public`],
    ["an omitted port", "postgresql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com/event_ticket_booking?sslmode=require"],
  ])("accepts supported URL configuration: %s", async (_case, databaseUrl) => {
    const script = await loadBootstrapScript();
    expectValidator(script);

    expect(script.getValidatedProductionDatabaseUrl(databaseUrl)).toBe(databaseUrl);
  });

  it.each([
    ["localhost", localDatabaseUrl, /DATABASE_URL must target a Render PostgreSQL database/i],
    ["test database", testDatabaseUrl, /DATABASE_URL must not target the test database/i],
    ["non-Render remote host", "postgresql://user:password@db.example.test:5432/event_ticket_booking", /DATABASE_URL must target a Render PostgreSQL database/i],
    ["malformed URL", "not-a-database-url", /DATABASE_URL must be a valid PostgreSQL URL/i],
    ["non-PostgreSQL protocol", "mysql://user:password@db.example.test:5432/event_ticket_booking", /DATABASE_URL must be a valid PostgreSQL URL/i],
    ["missing database name", "postgresql://user:password@dpg-example-a.oregon-postgres.render.com:5432", /DATABASE_URL must include a database name/i],
    ["zero port", "postgresql://user:password@dpg-example-a.oregon-postgres.render.com:0/event_ticket_booking", /DATABASE_URL must use a valid port/i],
    ["host override", `${renderDatabaseUrl}&host=remote.example`, /DATABASE_URL query parameters are not allowed/i],
    ["unsupported schema", `${renderDatabaseUrl}&schema=private`, /DATABASE_URL query parameters are not allowed/i],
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

  describe("safe failure diagnostics", () => {
    it.each([
      ["invalid NODE_ENV", { NODE_ENV: "development" }],
      ["invalid confirmation", { PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM: "NO" }],
    ])("reports %s without details", async (_case, overrides) => {
      await expectSafeDiagnostic(
        bootstrapEnvironment(overrides),
        "Production admin bootstrap stopped: invalid production confirmation or NODE_ENV.",
      );
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
    });

    it.each([
      ["malformed URL", "not-a-database-url", "Production admin bootstrap stopped: database URL rejected (malformed syntax)."],
      ["invalid port", "postgres://user:password@dpg-example-a.oregon-postgres.render.com:65536/event_ticket_booking?sslmode=require", "Production admin bootstrap stopped: database URL rejected (port)."],
      ["non-PostgreSQL protocol", "mysql://user:password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking", "Production admin bootstrap stopped: database URL rejected (protocol)."],
      ["rejected local URL", localDatabaseUrl, "Production admin bootstrap stopped: database URL rejected (hostname)."],
      ["unapproved hostname", "postgresql://user:password@db.example.test:5432/event_ticket_booking", "Production admin bootstrap stopped: database URL rejected (hostname)."],
      ["test database", testDatabaseUrl, "Production admin bootstrap stopped: database URL rejected (database target)."],
      ["malformed percent-encoding in database name", "postgres://user:password@dpg-example-a.oregon-postgres.render.com:5432/event%ZZname?sslmode=require", "Production admin bootstrap stopped: database URL rejected (database-name encoding)."],
      ["URL fragment", `${renderDatabaseUrl}#fragment`, "Production admin bootstrap stopped: database URL rejected (fragment)."],
      ["unsupported query parameter", `${renderDatabaseUrl}&application_name=bootstrap`, "Production admin bootstrap stopped: database URL rejected (query parameters)."],
    ])("reports a safe subcategory for %s without details", async (_case, databaseUrl, message) => {
      await expectSafeDiagnostic(
        bootstrapEnvironment({ DATABASE_URL: databaseUrl }),
        message,
      );
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
    });

    it("rejects surrounding whitespace as a safe malformed-input subcategory", async () => {
      await expectSafeDiagnostic(
        bootstrapEnvironment({ DATABASE_URL: ` ${renderDatabaseUrl} ` }),
        "Production admin bootstrap stopped: database URL rejected (surrounding whitespace).",
      );
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
    });

    it("reports database connection failures without exposing driver details", async () => {
      databaseMocks.prismaClient.user.findUnique.mockRejectedValue(
        Object.assign(new Error(`connect ECONNREFUSED ${renderDatabaseUrl}`), { code: "ECONNREFUSED" }),
      );

      await expectSafeDiagnostic(
        bootstrapEnvironment(),
        "Production admin bootstrap stopped: database connection failure.",
      );
      expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
    });

    it("reports an existing normalized email and preserves the account", async () => {
      databaseMocks.prismaClient.user.findUnique.mockResolvedValue({
        id: "existing-id",
        email: adminEmail,
        role: "USER",
        passwordHash: "existing-hash",
      });

      await expectSafeDiagnostic(
        bootstrapEnvironment({ PRODUCTION_ADMIN_EMAIL: ` ${adminEmail.toUpperCase()} ` }),
        "Production admin bootstrap stopped: normalized email already exists; existing account unchanged.",
      );
      expect(databaseMocks.prismaClient.user.create).not.toHaveBeenCalled();
      expect(databaseMocks.prismaClient.user.update).not.toHaveBeenCalled();
      expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
    });

    it("reports credential validation failures without values", async () => {
      await expectSafeDiagnostic(
        bootstrapEnvironment({ PRODUCTION_ADMIN_PASSWORD: "short" }),
        "Production admin bootstrap stopped: credential validation failure.",
      );
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
    });

    it("reports Prisma or account creation failures without driver details", async () => {
      databaseMocks.prismaClient.user.create.mockRejectedValue(
        new Error(`Prisma create failed for ${adminEmail} using ${renderDatabaseUrl} and ${passwordHash}`),
      );

      await expectSafeDiagnostic(
        bootstrapEnvironment(),
        "Production admin bootstrap stopped: Prisma or account creation failure.",
      );
      expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
    });

    it("logs the failing Prisma operation and sanitized error details while keeping the result generic", async () => {
      databaseMocks.prismaClient.user.create.mockRejectedValue(
        Object.assign(
          new Error(
            `Unique constraint failed; DATABASE_URL=${renderDatabaseUrl}; password=${adminPassword}; passwordHash=${passwordHash}; apiKey=temporary-test-key; docs=https://docs.example.invalid/path?key=temporary-test-key`,
          ),
          { name: "PrismaClientKnownRequestError", code: "P2002" },
        ),
      );
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);

      const succeeded = await runBootstrapDiagnostics(bootstrapEnvironment());

      expect(succeeded).toBe(false);
      expect(errorLog).toHaveBeenCalledWith("Temporary production admin bootstrap diagnostic", {
        stage: "user.create",
        errorName: "PrismaClientKnownRequestError",
        prismaErrorCode: "P2002",
        message: "Unique constraint failed; DATABASE_URL=[REDACTED]; password=[REDACTED]; passwordHash=[REDACTED]; apiKey=[REDACTED]; docs=[REDACTED]",
      });
      expect(errorLog).toHaveBeenCalledWith(
        "Production admin bootstrap stopped: Prisma or account creation failure.",
      );
      const output = JSON.stringify(errorLog.mock.calls);
      expect(output).not.toContain(renderDatabaseUrl);
      expect(output).not.toContain(adminEmail);
      expect(output).not.toContain(adminPassword);
      expect(output).not.toContain(passwordHash);
      expect(output).not.toContain("secret-password");
      expect(output).not.toContain("temporary-test-key");
      expect(output).not.toContain("docs.example.invalid");
      expect(databaseMocks.prismaClient.$disconnect).toHaveBeenCalledOnce();
    });
  });

  describe("local DATABASE_URL structure diagnostic", () => {
    it.each(completeUrlDiagnosticCases)("reports complete shared validator checks for $label", async ({ databaseUrl, flags }) => {
      await expectUrlStructureDiagnostic(databaseUrl, flags);
    });

    it("reports only structural checks from process.env without constructing Prisma", async () => {
      vi.stubEnv("DATABASE_URL", renderDatabaseUrl);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const script = await loadBootstrapScript();
      expectEnvironmentUrlDiagnostic(script);

      script.reportDatabaseUrlDiagnostic();

      expect(log).toHaveBeenCalledWith(JSON.stringify({
        databaseUrlPresent: true,
        hasSurroundingWhitespace: false,
        hasPostgresScheme: true,
        urlParsingSucceeded: true,
        hasPostgresProtocol: true,
        hasRenderHostnameSuffix: true,
        hasValidDatabaseName: true,
        hasValidDatabaseNameEncoding: true,
        portValid: true,
        queryParametersAllowed: true,
        hasDuplicateQueryParameters: false,
        hasUrlFragment: false,
        validationSucceeded: true,
      }));
      const output = JSON.stringify(log.mock.calls);
      expect(output).not.toContain("admin-user");
      expect(output).not.toContain("secret-password");
      expect(output).not.toContain("render.com");
      expect(output).not.toContain("event_ticket_booking");
      expect(output).not.toContain(renderDatabaseUrl);
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
      expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
    });

    it("reports whitespace and malformed-port structure without emitting input", async () => {
      vi.stubEnv("DATABASE_URL", ` ${renderDatabaseUrl.replace(":5432/", ":65536/")} `);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const script = await loadBootstrapScript();
      expectEnvironmentUrlDiagnostic(script);

      script.reportDatabaseUrlDiagnostic();

      expect(log).toHaveBeenCalledWith(JSON.stringify({
        databaseUrlPresent: true,
        hasSurroundingWhitespace: true,
        hasPostgresScheme: false,
        urlParsingSucceeded: false,
        hasPostgresProtocol: true,
        hasRenderHostnameSuffix: false,
        hasValidDatabaseName: false,
        hasValidDatabaseNameEncoding: false,
        portValid: false,
        queryParametersAllowed: false,
        hasDuplicateQueryParameters: false,
        hasUrlFragment: false,
        validationSucceeded: false,
      }));
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret-password");
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
      expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
    });

    it("reports missing DATABASE_URL without inspecting any fallback", async () => {
      vi.stubEnv("DATABASE_URL", "");
      vi.stubEnv("TEST_DATABASE_URL", renderDatabaseUrl);
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
      const script = await loadBootstrapScript();
      expectEnvironmentUrlDiagnostic(script);

      script.reportDatabaseUrlDiagnostic();

      expect(log).toHaveBeenCalledWith(JSON.stringify({
        databaseUrlPresent: false,
        hasSurroundingWhitespace: false,
        hasPostgresScheme: false,
        urlParsingSucceeded: false,
        hasPostgresProtocol: false,
        hasRenderHostnameSuffix: false,
        hasValidDatabaseName: false,
        hasValidDatabaseNameEncoding: false,
        portValid: false,
        queryParametersAllowed: false,
        hasDuplicateQueryParameters: false,
        hasUrlFragment: false,
        validationSucceeded: false,
      }));
      expect(JSON.stringify(log.mock.calls)).not.toContain("secret-password");
      expect(databaseMocks.adapter).not.toHaveBeenCalled();
      expect(databaseMocks.clientConstructor).not.toHaveBeenCalled();
    });
  });
});
