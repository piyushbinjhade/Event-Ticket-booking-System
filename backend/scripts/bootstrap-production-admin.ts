import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { registerSchema } from "../src/modules/auth/auth.schema.js";
import { pathToFileURL } from "node:url";

const bcryptWorkFactor = 12;
const confirmationValue = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP";
const testDatabaseName = "event_ticket_booking_test";

type DatabaseUrlFailureCategory =
  | "database-url-malformed"
  | "database-url-port"
  | "database-url-whitespace"
  | "database-url-fragment"
  | "database-url-encoding"
  | "database-url-protocol"
  | "database-url-hostname"
  | "database-url-database"
  | "database-url-query";
type FailureCategory = "configuration" | DatabaseUrlFailureCategory | "connection" | "existing-email" | "credentials" | "prisma";

class DatabaseUrlValidationFailure extends Error {
  constructor(readonly category: DatabaseUrlFailureCategory, message: string) {
    super(message);
    this.name = "DatabaseUrlValidationFailure";
  }
}

class ProductionBootstrapFailure extends Error {
  constructor(readonly category: FailureCategory, message = "Production admin bootstrap failed.") {
    super(message);
    this.name = "ProductionBootstrapFailure";
  }
}

const safeFailureMessages: Record<FailureCategory, string> = {
  configuration: "Production admin bootstrap stopped: invalid production confirmation or NODE_ENV.",
  "database-url-malformed": "Production admin bootstrap stopped: database URL rejected (malformed syntax).",
  "database-url-port": "Production admin bootstrap stopped: database URL rejected (port).",
  "database-url-whitespace": "Production admin bootstrap stopped: database URL rejected (surrounding whitespace).",
  "database-url-fragment": "Production admin bootstrap stopped: database URL rejected (fragment).",
  "database-url-encoding": "Production admin bootstrap stopped: database URL rejected (database-name encoding).",
  "database-url-protocol": "Production admin bootstrap stopped: database URL rejected (protocol).",
  "database-url-hostname": "Production admin bootstrap stopped: database URL rejected (hostname).",
  "database-url-database": "Production admin bootstrap stopped: database URL rejected (database target).",
  "database-url-query": "Production admin bootstrap stopped: database URL rejected (query parameters).",
  connection: "Production admin bootstrap stopped: database connection failure.",
  "existing-email": "Production admin bootstrap stopped: normalized email already exists; existing account unchanged.",
  credentials: "Production admin bootstrap stopped: credential validation failure.",
  prisma: "Production admin bootstrap stopped: Prisma or account creation failure.",
};

function hasInvalidExplicitPort(value: string): boolean {
  const match = /^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i.exec(value);
  if (!match) {
    return false;
  }

  const authority = match[1];
  const hostPort = authority.slice(authority.lastIndexOf("@") + 1);
  let portText: string | undefined;

  if (hostPort.startsWith("[")) {
    const closingBracket = hostPort.indexOf("]");
    if (closingBracket < 0) {
      return false;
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
    return false;
  }
  if (!/^\d+$/.test(portText)) {
    return true;
  }

  const port = Number(portText);
  return !Number.isSafeInteger(port) || port < 1 || port > 65535;
}

export function getValidatedProductionDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new DatabaseUrlValidationFailure("database-url-malformed", "DATABASE_URL is required for the production admin bootstrap.");
  }

  if (value.trim() !== value) {
    throw new DatabaseUrlValidationFailure("database-url-whitespace", "DATABASE_URL must not contain surrounding whitespace.");
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(value);
  } catch {
    if (hasInvalidExplicitPort(value)) {
      throw new DatabaseUrlValidationFailure("database-url-port", "DATABASE_URL must use a valid port.");
    }
    throw new DatabaseUrlValidationFailure("database-url-malformed", "DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (databaseUrl.protocol !== "postgres:" && databaseUrl.protocol !== "postgresql:") {
    throw new DatabaseUrlValidationFailure("database-url-protocol", "DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (databaseUrl.port === "0") {
    throw new DatabaseUrlValidationFailure("database-url-port", "DATABASE_URL must use a valid port.");
  }

  if (!databaseUrl.hostname.endsWith(".render.com")) {
    throw new DatabaseUrlValidationFailure("database-url-hostname", "DATABASE_URL must target a Render PostgreSQL database.");
  }

  if (value.includes("#") || databaseUrl.hash) {
    throw new DatabaseUrlValidationFailure("database-url-fragment", "DATABASE_URL fragments are not allowed.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  } catch {
    throw new DatabaseUrlValidationFailure("database-url-encoding", "DATABASE_URL database name encoding is invalid.");
  }

  if (!databaseName) {
    throw new DatabaseUrlValidationFailure("database-url-database", "DATABASE_URL must include a database name.");
  }
  if (databaseName === testDatabaseName) {
    throw new DatabaseUrlValidationFailure("database-url-database", "DATABASE_URL must not target the test database.");
  }

  const queryParameterNames = new Set<string>();
  for (const [name, parameterValue] of databaseUrl.searchParams) {
    if (queryParameterNames.has(name)) {
      throw new DatabaseUrlValidationFailure("database-url-query", "DATABASE_URL query parameters are not allowed.");
    }
    queryParameterNames.add(name);

    const allowedParameter = (name === "sslmode" && parameterValue === "require")
      || (name === "schema" && parameterValue === "public");
    if (!allowedParameter) {
      throw new DatabaseUrlValidationFailure("database-url-query", "DATABASE_URL query parameters are not allowed.");
    }
  }

  return value;
}

function getAdminCredentials(environment: Record<string, string | undefined>) {
  const suppliedEmail = environment.PRODUCTION_ADMIN_EMAIL;
  if (!suppliedEmail?.trim()) {
    throw new Error("PRODUCTION_ADMIN_EMAIL is required.");
  }

  const email = suppliedEmail.trim().toLowerCase();
  if (!registerSchema.shape.email.safeParse(email).success) {
    throw new Error("PRODUCTION_ADMIN_EMAIL must be a valid email address.");
  }

  const password = environment.PRODUCTION_ADMIN_PASSWORD;
  if (!password) {
    throw new Error("PRODUCTION_ADMIN_PASSWORD is required.");
  }
  if (!registerSchema.shape.password.safeParse(password).success) {
    throw new Error("PRODUCTION_ADMIN_PASSWORD must be at least 8 characters.");
  }

  return { email, password };
}

function validateBootstrapEnvironment(environment: Record<string, string | undefined>) {
  if (environment.NODE_ENV !== "production") {
    throw new ProductionBootstrapFailure("configuration", "NODE_ENV must be set to production for this bootstrap.");
  }
  if (environment.PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM !== confirmationValue) {
    throw new ProductionBootstrapFailure("configuration", "Explicit production admin bootstrap confirmation is required.");
  }

  let connectionString: string;
  try {
    connectionString = getValidatedProductionDatabaseUrl(environment.DATABASE_URL);
  } catch (error) {
    if (error instanceof DatabaseUrlValidationFailure) {
      throw new ProductionBootstrapFailure(error.category, error.message);
    }
    throw new ProductionBootstrapFailure("database-url-malformed", "DATABASE_URL is invalid or rejected.");
  }

  let credentials: ReturnType<typeof getAdminCredentials>;
  try {
    credentials = getAdminCredentials(environment);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Production admin credentials are invalid.";
    throw new ProductionBootstrapFailure("credentials", message);
  }

  return { connectionString, ...credentials };
}

function isDatabaseConnectionFailure(error: unknown): boolean {
  const connectionCodes = new Set([
    "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH",
    "ENOTFOUND", "EAI_AGAIN", "P1000", "P1001", "P1002", "P1003", "P1010", "P1011",
    "08000", "08001", "08003", "08006", "28000", "28P01", "3D000", "57P01", "57P03",
  ]);

  let current = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
    if (current.name === "PrismaClientInitializationError") {
      return true;
    }

    const code: unknown = Reflect.get(current, "code");
    if (typeof code === "string" && connectionCodes.has(code)) {
      return true;
    }

    current = current.cause;
  }

  return false;
}

function categorizePrismaFailure(error: unknown): ProductionBootstrapFailure {
  if (error instanceof ProductionBootstrapFailure) {
    return error;
  }
  return new ProductionBootstrapFailure(isDatabaseConnectionFailure(error) ? "connection" : "prisma");
}

export async function bootstrapProductionAdmin(
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  const { connectionString, email, password } = validateBootstrapEnvironment(environment);
  let prisma: PrismaClient | undefined;
  let failure: ProductionBootstrapFailure | undefined;

  try {
    const adapter = new PrismaPg({ connectionString });
    prisma = new PrismaClient({ adapter });

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ProductionBootstrapFailure("existing-email", "A user with this email already exists; no changes were made.");
    }

    const passwordHash = await bcrypt.hash(password, bcryptWorkFactor);
    await prisma.user.create({
      data: { email, passwordHash, role: "ADMIN" },
      select: { id: true, email: true, role: true },
    });
  } catch (error) {
    failure = categorizePrismaFailure(error);
  } finally {
    if (prisma) {
      try {
        await prisma.$disconnect();
      } catch (error) {
        failure ??= categorizePrismaFailure(error);
      }
    }
  }

  if (failure) {
    throw failure;
  }

  console.log("Production admin account created.");
}

export async function runProductionAdminBootstrap(
  environment: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  try {
    await bootstrapProductionAdmin(environment);
    return true;
  } catch (error) {
    const failure = categorizePrismaFailure(error);
    console.error(safeFailureMessages[failure.category]);
    return false;
  }
}

function isDirectExecution(): boolean {
  return process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isDirectExecution()) {
  runProductionAdminBootstrap(process.env).then((succeeded) => {
    if (!succeeded) {
      process.exitCode = 1;
    }
  });
}
