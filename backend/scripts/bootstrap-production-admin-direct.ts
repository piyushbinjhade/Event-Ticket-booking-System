import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import bcrypt from "bcrypt";
import { Pool, type PoolClient } from "pg";
import { registerSchema } from "../src/modules/auth/auth.schema.js";

const bcryptWorkFactor = 12;
const confirmationValue = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP";
const testDatabaseName = "event_ticket_booking_test";
const userLookupSql = 'SELECT "id" FROM public."User" WHERE "email" = $1 LIMIT 1';
const userInsertSql = 'INSERT INTO public."User" ("id", "email", "passwordHash", "role") VALUES ($1::uuid, $2, $3, $4::public."UserRole")';

type BootstrapFailureKind = "configuration" | "credentials" | "database-url" | "existing-email";
type BootstrapStage =
  | "pool-construction"
  | "connection"
  | "transaction.begin"
  | "duplicate.lookup"
  | "bcrypt.hash"
  | "insert"
  | "commit"
  | "rollback"
  | "client.release"
  | "pool.end";

type BootstrapDiagnostic = {
  stage: BootstrapStage;
  errorName: string;
  sqlStateCode?: string;
  message: string;
};

class ProductionAdminDirectBootstrapFailure extends Error {
  constructor(
    readonly kind: BootstrapFailureKind,
    message: string,
  ) {
    super(message);
    this.name = "ProductionAdminDirectBootstrapFailure";
  }
}

class ProductionAdminDirectBootstrapOperationFailure extends Error {
  constructor(readonly diagnostics: BootstrapDiagnostic[]) {
    super("Production admin direct bootstrap failed; no database details were logged.");
    this.name = "ProductionAdminDirectBootstrapOperationFailure";
  }
}

function getExplicitPortValidity(value: string): boolean | undefined {
  const match = /^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i.exec(value);
  if (!match) {
    return undefined;
  }

  const authority = match[1];
  const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
  let portText: string | undefined;

  if (hostPort.startsWith("[")) {
    const closingBracket = hostPort.indexOf("]");
    if (closingBracket < 0) {
      return undefined;
    }
    const suffix = hostPort.slice(closingBracket + 1);
    if (suffix.startsWith(":")) {
      portText = suffix.slice(1);
    }
  } else {
    const colonIndex = hostPort.lastIndexOf(":");
    if (colonIndex >= 0) {
      portText = hostPort.slice(colonIndex + 1);
    }
  }

  if (portText === undefined) {
    return undefined;
  }
  if (!/^\d+$/.test(portText)) {
    return false;
  }

  const port = Number(portText);
  return Number.isSafeInteger(port) && port >= 1 && port <= 65535;
}

export function getValidatedProductionAdminDatabaseUrl(value: string | undefined): string {
  if (typeof value !== "string" || value.length === 0 || value.trim() !== value || /\s/.test(value)) {
    throw new ProductionAdminDirectBootstrapFailure(
      "database-url",
      "DATABASE_URL is missing or contains whitespace.",
    );
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(value);
  } catch {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL is malformed.");
  }

  if (databaseUrl.protocol !== "postgres:" && databaseUrl.protocol !== "postgresql:") {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL must use PostgreSQL.");
  }
  if (
    databaseUrl.hostname.length <= ".render.com".length
    || !databaseUrl.hostname.endsWith(".render.com")
  ) {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL must target Render PostgreSQL.");
  }
  if (getExplicitPortValidity(value) === false) {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL has an invalid port.");
  }
  if (value.includes("#") || databaseUrl.hash) {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL fragments are not allowed.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  } catch {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL has invalid database-name encoding.");
  }
  if (!databaseName || databaseName.includes("/") || databaseName === testDatabaseName) {
    throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL has an invalid database target.");
  }

  const queryParameterNames = new Set<string>();
  for (const [name, parameterValue] of databaseUrl.searchParams) {
    if (queryParameterNames.has(name)) {
      throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL has duplicate query parameters.");
    }
    queryParameterNames.add(name);

    const supportedParameter = (name === "sslmode" && parameterValue === "require")
      || (name === "schema" && parameterValue === "public");
    if (!supportedParameter) {
      throw new ProductionAdminDirectBootstrapFailure("database-url", "DATABASE_URL has unsupported query parameters.");
    }
  }

  return value;
}

function getConnectionSecrets(connectionString: string): string[] {
  const parsedUrl = new URL(connectionString);
  const databaseName = decodeURIComponent(parsedUrl.pathname.slice(1));
  const decodeComponent = (component: string) => {
    try {
      return decodeURIComponent(component);
    } catch {
      return component;
    }
  };
  return [
    connectionString,
    parsedUrl.username,
    decodeComponent(parsedUrl.username),
    parsedUrl.password,
    decodeComponent(parsedUrl.password),
    parsedUrl.hostname,
    parsedUrl.port,
    databaseName,
    ...Array.from(parsedUrl.searchParams.entries()).flat(),
  ].filter(Boolean);
}

function getSafeErrorName(error: unknown, sensitiveValues: string[]): string {
  if (!(error instanceof Error) || typeof error.name !== "string") {
    return "UnknownError";
  }
  const rawName = error.name;
  if (
    sensitiveValues.some((secret) => secret && rawName.toLowerCase().includes(secret.toLowerCase()))
    || /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(rawName)
    || /\bpostgres(?:ql)?:\/\//i.test(rawName)
  ) {
    return "Error";
  }
  const name = rawName.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 80);
  return name || "UnknownError";
}

function getSqlStateCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  const code = error.code;
  return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
}

function getSafeErrorMessage(error: unknown, sensitiveValues: string[]): string {
  if (!(error instanceof Error) || typeof error.message !== "string") {
    return "Unknown failure.";
  }

  let message = error.message;
  for (const secret of [...new Set(sensitiveValues.filter(Boolean))].sort((a, b) => b.length - a.length)) {
    try {
      const escapedSecret = secret.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      message = message.replace(new RegExp(escapedSecret, "gi"), "[REDACTED]");
      const escapedEncodedSecret = encodeURIComponent(secret).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      message = message.replace(new RegExp(escapedEncodedSecret, "gi"), "[REDACTED]");
    } catch {
      // Some malformed Unicode strings cannot be URI-encoded.
    }
  }

  message = message
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[REDACTED]")
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.render\.com\b/gi, "[REDACTED]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED]")
    .replace(
      /\b(password(?:hash)?|pass|database_url|connection(?:string)?|username|user|hostname|host|email|token|secret|api[_-]?key)\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[REDACTED]",
    )
    .replace(/\(([^)]*)\)=\([^)]*\)/g, "($1)=([REDACTED])")
    .replace(/[\r\n\t]+/g, " ")
    .trim();

  return (message || "Unknown failure.").slice(0, 300);
}

function createBootstrapDiagnostic(
  stage: BootstrapStage,
  error: unknown,
  sensitiveValues: string[],
): BootstrapDiagnostic {
  return {
    stage,
    errorName: getSafeErrorName(error, sensitiveValues),
    sqlStateCode: getSqlStateCode(error),
    message: getSafeErrorMessage(error, sensitiveValues),
  };
}

async function runStage<T>(
  stage: BootstrapStage,
  operation: () => Promise<T>,
  diagnostics: BootstrapDiagnostic[],
  sensitiveValues: string[],
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    diagnostics.push(createBootstrapDiagnostic(stage, error, sensitiveValues));
    throw error;
  }
}

function getValidatedConfiguration(environment: Record<string, string | undefined>) {
  if (environment.NODE_ENV !== "production") {
    throw new ProductionAdminDirectBootstrapFailure("configuration", "NODE_ENV must be production.");
  }
  if (environment.PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM !== confirmationValue) {
    throw new ProductionAdminDirectBootstrapFailure("configuration", "Production bootstrap confirmation is required.");
  }

  const connectionString = getValidatedProductionAdminDatabaseUrl(environment.DATABASE_URL);
  const suppliedEmail = environment.PRODUCTION_ADMIN_EMAIL;
  if (!suppliedEmail?.trim()) {
    throw new ProductionAdminDirectBootstrapFailure("credentials", "Production admin credentials are invalid.");
  }

  const email = suppliedEmail.trim().toLowerCase();
  if (!registerSchema.shape.email.safeParse(email).success) {
    throw new ProductionAdminDirectBootstrapFailure("credentials", "Production admin credentials are invalid.");
  }

  const password = environment.PRODUCTION_ADMIN_PASSWORD;
  if (!password || !registerSchema.shape.password.safeParse(password).success) {
    throw new ProductionAdminDirectBootstrapFailure("credentials", "Production admin credentials are invalid.");
  }

  return { connectionString, email, password };
}

export async function bootstrapProductionAdminDirect(
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  const { connectionString, email, password } = getValidatedConfiguration(environment);
  const sensitiveValues = [...getConnectionSecrets(connectionString), email, password];
  const diagnostics: BootstrapDiagnostic[] = [];
  let pool: Pool | undefined;
  let client: PoolClient | undefined;
  let transactionOpen = false;
  let operationError: unknown;

  try {
    try {
      pool = new Pool({ connectionString });
    } catch (error) {
      diagnostics.push(createBootstrapDiagnostic("pool-construction", error, sensitiveValues));
      operationError = error;
    }

    if (pool) {
      try {
        client = await runStage("connection", () => pool!.connect(), diagnostics, sensitiveValues);
        await runStage("transaction.begin", () => client!.query("BEGIN"), diagnostics, sensitiveValues);
        transactionOpen = true;

        const existingUser = await runStage(
          "duplicate.lookup",
          () => client!.query<{ id: string }>(userLookupSql, [email]),
          diagnostics,
          sensitiveValues,
        );
        if (existingUser.rows.length > 0) {
          throw new ProductionAdminDirectBootstrapFailure(
            "existing-email",
            "An account with this email already exists; no changes were made.",
          );
        }

        const passwordHash = await runStage(
          "bcrypt.hash",
          () => bcrypt.hash(password, bcryptWorkFactor),
          diagnostics,
          sensitiveValues,
        );
        const userId = randomUUID();
        const insertParameters = [userId, email, passwordHash, "ADMIN"];
        sensitiveValues.push(...insertParameters);
        await runStage(
          "insert",
          () => client!.query(userInsertSql, insertParameters),
          diagnostics,
          sensitiveValues,
        );
        await runStage("commit", () => client!.query("COMMIT"), diagnostics, sensitiveValues);
        transactionOpen = false;
      } catch (error) {
        operationError = error;
        if (client && transactionOpen) {
          try {
            await runStage("rollback", () => client!.query("ROLLBACK"), diagnostics, sensitiveValues);
            transactionOpen = false;
          } catch {
            transactionOpen = false;
          }
        }
      }
    }
  } finally {
    if (client) {
      try {
        client.release();
      } catch (error) {
        diagnostics.push(createBootstrapDiagnostic("client.release", error, sensitiveValues));
      }
    }
    if (pool) {
      try {
        await pool.end();
      } catch (error) {
        diagnostics.push(createBootstrapDiagnostic("pool.end", error, sensitiveValues));
      }
    }
  }

  if (diagnostics.length > 0) {
    throw new ProductionAdminDirectBootstrapOperationFailure(diagnostics);
  }
  if (operationError) {
    throw operationError;
  }

  console.log("Production admin account created.");
}

export async function runProductionAdminDirectBootstrap(
  environment: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  try {
    await bootstrapProductionAdminDirect(environment);
    return true;
  } catch (error) {
    if (error instanceof ProductionAdminDirectBootstrapOperationFailure) {
      for (const diagnostic of error.diagnostics) {
        console.error("Temporary production admin direct bootstrap diagnostic", diagnostic);
      }
    }
    const message = error instanceof ProductionAdminDirectBootstrapFailure
      ? error.message
      : "Production admin direct bootstrap failed; no database details were logged.";
    console.error(message);
    return false;
  }
}

function isDirectExecution(): boolean {
  return process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isDirectExecution()) {
  runProductionAdminDirectBootstrap(process.env).then((succeeded) => {
    if (!succeeded) {
      process.exitCode = 1;
    }
  });
}
