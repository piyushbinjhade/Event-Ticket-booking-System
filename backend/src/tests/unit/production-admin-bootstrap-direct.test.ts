import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const databaseMocks = vi.hoisted(() => ({
  Pool: vi.fn(),
  connect: vi.fn(),
  end: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
  hash: vi.fn(),
  client: {
    query: vi.fn(),
    release: vi.fn(),
  },
  pool: {
    connect: vi.fn(),
    end: vi.fn(),
  },
}));

vi.mock("pg", () => ({ Pool: databaseMocks.Pool }));
vi.mock("bcrypt", () => ({ default: { hash: databaseMocks.hash } }));

const confirmation = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP";
const renderDatabaseUrl = "postgresql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking?sslmode=require";
const testDatabaseUrl = "postgresql://admin-user:secret-password@dpg-example-a.oregon-postgres.render.com:5432/event_ticket_booking_test?sslmode=require";
const adminEmail = "new-admin@example.test";
const adminPassword = "a-long-direct-bootstrap-password";
const passwordHash = "direct-bootstrap-test-password-hash";
const userLookupSql = 'SELECT "id" FROM public."User" WHERE "email" = $1 LIMIT 1';
const diagnosticLabel = "Temporary production admin direct bootstrap diagnostic";

type DiagnosticFailureCase = {
  label: string;
  stage: string;
  arrange: (error: Error) => void;
};

const diagnosticFailureCases: DiagnosticFailureCase[] = [
  {
    label: "connection",
    stage: "connection",
    arrange: (error) => databaseMocks.pool.connect.mockRejectedValue(error),
  },
  {
    label: "transaction begin",
    stage: "transaction.begin",
    arrange: (error) => databaseMocks.client.query.mockImplementation(async (sql: string) => {
      if (sql === "BEGIN") throw error;
      return { rows: [] };
    }),
  },
  {
    label: "duplicate lookup",
    stage: "duplicate.lookup",
    arrange: (error) => databaseMocks.client.query.mockImplementation(async (sql: string) => {
      if (sql === userLookupSql) throw error;
      return { rows: [] };
    }),
  },
  {
    label: "bcrypt hashing",
    stage: "bcrypt.hash",
    arrange: (error) => databaseMocks.hash.mockRejectedValue(error),
  },
  {
    label: "INSERT",
    stage: "insert",
    arrange: (error) => databaseMocks.client.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith("INSERT INTO")) throw error;
      return { rows: [] };
    }),
  },
  {
    label: "COMMIT",
    stage: "commit",
    arrange: (error) => databaseMocks.client.query.mockImplementation(async (sql: string) => {
      if (sql === "COMMIT") throw error;
      return { rows: [] };
    }),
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

async function loadDirectBootstrap() {
  return import("../../../scripts/bootstrap-production-admin-direct.js");
}

function postgresFailure(message = "synthetic PostgreSQL failure"): Error {
  return Object.assign(new Error(message), { name: "MockPostgresError", code: "08006" });
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  databaseMocks.Pool.mockImplementation(function () {
    return databaseMocks.pool;
  });
  databaseMocks.pool.connect.mockResolvedValue(databaseMocks.client);
  databaseMocks.pool.end.mockResolvedValue(undefined);
  databaseMocks.client.query.mockResolvedValue({ rows: [] });
  databaseMocks.client.release.mockReturnValue(undefined);
  databaseMocks.hash.mockResolvedValue(passwordHash);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("direct production admin bootstrap", () => {
  describe("temporary failure diagnostics", () => {
    it.each(diagnosticFailureCases)("reports the $label failure stage and SQLSTATE", async ({ stage, arrange }) => {
      arrange(postgresFailure());
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

      expect(await runProductionAdminDirectBootstrap(bootstrapEnvironment())).toBe(false);
      expect(errorLog).toHaveBeenCalledWith(
        diagnosticLabel,
        expect.objectContaining({
          stage,
          errorName: "MockPostgresError",
          sqlStateCode: "08006",
          message: "synthetic PostgreSQL failure",
        }),
      );
    });

    it("reports rollback and cleanup failures at their own stages", async () => {
      databaseMocks.client.query.mockImplementation(async (sql: string) => {
        if (sql.startsWith("INSERT INTO")) throw postgresFailure("insert failed");
        if (sql === "ROLLBACK") throw postgresFailure("rollback failed");
        return { rows: [] };
      });
      databaseMocks.pool.end.mockRejectedValue(postgresFailure("pool end failed"));
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

      expect(await runProductionAdminDirectBootstrap(bootstrapEnvironment())).toBe(false);

      for (const [stage, message] of [
        ["insert", "insert failed"],
        ["rollback", "rollback failed"],
        ["pool.end", "pool end failed"],
      ]) {
        expect(errorLog).toHaveBeenCalledWith(
          diagnosticLabel,
          expect.objectContaining({
            stage,
            errorName: "MockPostgresError",
            sqlStateCode: "08006",
            message,
          }),
        );
      }
      expect(databaseMocks.client.release).toHaveBeenCalledOnce();
      expect(databaseMocks.pool.end).toHaveBeenCalledOnce();
    });

    it("redacts URL, credentials, email, and every INSERT parameter from bounded messages", async () => {
      let insertParameters: unknown[] = [];
      databaseMocks.client.query.mockImplementation(async (sql: string, values: unknown[] = []) => {
        if (sql.startsWith("INSERT INTO")) {
          insertParameters = values;
          throw Object.assign(
            new Error(
              `insert failed DATABASE_URL=${renderDatabaseUrl}; email=${adminEmail}; password=${adminPassword}; passwordHash=${passwordHash}; apiKey=temporary-test-key; params=${values.join("|")} ${"x".repeat(500)}`,
            ),
            { name: "MockPostgresError", code: "23505" },
          );
        }
        return { rows: [] };
      });
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

      expect(await runProductionAdminDirectBootstrap(bootstrapEnvironment())).toBe(false);

      const diagnosticCall = errorLog.mock.calls.find(([label]) => label === diagnosticLabel);
      expect(diagnosticCall).toBeDefined();
      expect(diagnosticCall?.[1]).toEqual(expect.objectContaining({
        stage: "insert",
        errorName: "MockPostgresError",
        sqlStateCode: "23505",
      }));
      const output = JSON.stringify(errorLog.mock.calls);
      for (const secret of [
        renderDatabaseUrl,
        adminEmail,
        adminPassword,
        passwordHash,
        "temporary-test-key",
        ...insertParameters.map(String),
      ]) {
        expect(output).not.toContain(secret);
      }

      const detail = diagnosticCall?.[1];
      if (typeof detail !== "object" || detail === null) {
        throw new Error("Expected diagnostic details.");
      }
      const message = Reflect.get(detail, "message");
      expect(typeof message).toBe("string");
      if (typeof message !== "string") {
        throw new Error("Expected a sanitized diagnostic message.");
      }
      expect(message.length).toBeLessThanOrEqual(300);
    });

    it.each([
      ["client.release", (error: Error) => databaseMocks.client.release.mockImplementation(() => { throw error; })],
      ["pool.end", (error: Error) => databaseMocks.pool.end.mockRejectedValue(error)],
    ])("reports %s cleanup errors", async (stage, arrange) => {
      arrange(postgresFailure("cleanup failed"));
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

      expect(await runProductionAdminDirectBootstrap(bootstrapEnvironment())).toBe(false);
      expect(errorLog).toHaveBeenCalledWith(
        diagnosticLabel,
        expect.objectContaining({
          stage,
          errorName: "MockPostgresError",
          sqlStateCode: "08006",
          message: "cleanup failed",
        }),
      );
    });

    it("reports Pool construction failures without leaking the underlying message", async () => {
      databaseMocks.Pool.mockImplementationOnce(function () {
        throw postgresFailure(`pool failed ${renderDatabaseUrl}`);
      });
      const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

      expect(await runProductionAdminDirectBootstrap(bootstrapEnvironment())).toBe(false);
      expect(errorLog).toHaveBeenCalledWith(
        diagnosticLabel,
        expect.objectContaining({
          stage: "pool-construction",
          errorName: "MockPostgresError",
          sqlStateCode: "08006",
          message: "pool failed [REDACTED]",
        }),
      );
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain(renderDatabaseUrl);
    });
  });

  describe("DATABASE_URL validation", () => {
    it("accepts a Render PostgreSQL URL with an explicitly supported SSL option", async () => {
      const { getValidatedProductionAdminDatabaseUrl } = await loadDirectBootstrap();

      expect(getValidatedProductionAdminDatabaseUrl(renderDatabaseUrl)).toBe(renderDatabaseUrl);
    });

    it.each([
      ["a local database", "postgresql://user:password@localhost:5432/event_ticket_booking"],
      ["the test database", testDatabaseUrl],
      ["an unsupported protocol", "mysql://user:password@dpg-example-a.oregon-postgres.render.com/event_ticket_booking"],
      ["surrounding whitespace", ` ${renderDatabaseUrl} `],
      ["an unsupported query parameter", `${renderDatabaseUrl}&host=other.example.test`],
      ["a duplicate query parameter", `${renderDatabaseUrl}&sslmode=require`],
    ])("rejects %s", async (_case, databaseUrl) => {
      const { getValidatedProductionAdminDatabaseUrl } = await loadDirectBootstrap();

      expect(() => getValidatedProductionAdminDatabaseUrl(databaseUrl)).toThrow();
    });
  });

  it("registers a separate npm command without replacing the Prisma bootstrap", () => {
    const packageJson: unknown = JSON.parse(readFileSync("package.json", "utf8"));
    if (typeof packageJson !== "object" || packageJson === null) {
      throw new Error("backend/package.json must contain a JSON object.");
    }
    const scripts = Reflect.get(packageJson, "scripts");

    expect(scripts).toEqual(expect.objectContaining({
      "bootstrap:admin:production": "tsx scripts/bootstrap-production-admin.ts",
      "bootstrap:admin:direct": "tsx scripts/bootstrap-production-admin-direct.ts",
    }));
  });

  it("requires production mode and exact confirmation before opening a pool", async () => {
    const { bootstrapProductionAdminDirect } = await loadDirectBootstrap();

    await expect(bootstrapProductionAdminDirect(bootstrapEnvironment({
      NODE_ENV: "development",
    }))).rejects.toThrow();
    await expect(bootstrapProductionAdminDirect(bootstrapEnvironment({
      PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM: "wrong-confirmation",
    }))).rejects.toThrow();
    expect(databaseMocks.Pool).not.toHaveBeenCalled();
  });

  it("refuses a normalized existing email and makes no account changes", async () => {
    databaseMocks.client.query.mockImplementation(async (sql: string) => (
      sql === userLookupSql ? { rows: [{ id: "existing-user-id" }] } : { rows: [] }
    ));
    const { bootstrapProductionAdminDirect } = await loadDirectBootstrap();

    await expect(bootstrapProductionAdminDirect(bootstrapEnvironment({
      PRODUCTION_ADMIN_EMAIL: ` ${adminEmail.toUpperCase()} `,
    }))).rejects.toThrow(/already exists/i);

    expect(databaseMocks.client.query).toHaveBeenCalledWith(userLookupSql, [adminEmail]);
    expect(databaseMocks.client.query.mock.calls.some(([sql]) => String(sql).startsWith("INSERT"))).toBe(false);
    expect(databaseMocks.hash).not.toHaveBeenCalled();
    expect(databaseMocks.client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(databaseMocks.client.release).toHaveBeenCalledOnce();
    expect(databaseMocks.pool.end).toHaveBeenCalledOnce();
  });

  it("inserts a normalized ADMIN with a UUID, enum role, and schema timestamp default in a transaction", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const { bootstrapProductionAdminDirect } = await loadDirectBootstrap();

    await bootstrapProductionAdminDirect(bootstrapEnvironment({
      PRODUCTION_ADMIN_EMAIL: ` ${adminEmail.toUpperCase()} `,
    }));

    expect(databaseMocks.Pool).toHaveBeenCalledWith({ connectionString: renderDatabaseUrl });
    expect(databaseMocks.client.query).toHaveBeenNthCalledWith(1, "BEGIN");
    expect(databaseMocks.client.query).toHaveBeenCalledWith(userLookupSql, [adminEmail]);
    expect(databaseMocks.hash).toHaveBeenCalledWith(adminPassword, 12);

    const insertCall = databaseMocks.client.query.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO"));
    expect(insertCall).toBeDefined();
    expect(insertCall?.[0]).toContain('INSERT INTO public."User"');
    expect(insertCall?.[0]).toContain('"id", "email", "passwordHash", "role"');
    expect(insertCall?.[0]).toContain('$4::public."UserRole"');
    expect(insertCall?.[0]).not.toContain('"createdAt"');
    expect(insertCall?.[0]).not.toContain(adminEmail);
    expect(insertCall?.[0]).not.toContain(adminPassword);
    expect(insertCall?.[0]).not.toContain(passwordHash);
    expect(insertCall?.[1]).toEqual([
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
      adminEmail,
      passwordHash,
      "ADMIN",
    ]);

    expect(databaseMocks.client.query).toHaveBeenLastCalledWith("COMMIT");
    expect(databaseMocks.client.release).toHaveBeenCalledOnce();
    expect(databaseMocks.pool.end).toHaveBeenCalledOnce();
    const output = JSON.stringify(log.mock.calls);
    expect(output).not.toContain(renderDatabaseUrl);
    expect(output).not.toContain(adminEmail);
    expect(output).not.toContain(adminPassword);
    expect(output).not.toContain(passwordHash);
  });

  it("rolls back and closes the connection when a database query fails", async () => {
    databaseMocks.client.query.mockImplementation(async (sql: string) => {
      if (String(sql).startsWith("INSERT INTO")) {
        throw Object.assign(
          new Error(`database insert failed ${renderDatabaseUrl} ${adminPassword} ${passwordHash}`),
          { code: "23505" },
        );
      }
      return { rows: [] };
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { runProductionAdminDirectBootstrap } = await loadDirectBootstrap();

    const succeeded = await runProductionAdminDirectBootstrap(bootstrapEnvironment());

    expect(succeeded).toBe(false);
    expect(errorLog).toHaveBeenCalledWith(
      "Production admin direct bootstrap failed; no database details were logged.",
    );
    const output = JSON.stringify(errorLog.mock.calls);
    expect(output).not.toContain(renderDatabaseUrl);
    expect(output).not.toContain(adminEmail);
    expect(output).not.toContain(adminPassword);
    expect(output).not.toContain(passwordHash);
    expect(databaseMocks.client.query).toHaveBeenCalledWith("ROLLBACK");
    expect(databaseMocks.client.release).toHaveBeenCalledOnce();
    expect(databaseMocks.pool.end).toHaveBeenCalledOnce();
  });
});
