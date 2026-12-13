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

function getExplicitPortValidity(value: string): boolean | undefined {
  const match = /^[a-z][a-z\d+.-]*:\/\/([^/?#]*)/i.exec(value.trim());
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

type ProductionDatabaseUrlChecks = {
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

type ProductionDatabaseUrlValidation = {
  checks: ProductionDatabaseUrlChecks;
  connectionString?: string;
  failure?: DatabaseUrlValidationFailure;
};

export function validateProductionDatabaseUrl(value: string | undefined): ProductionDatabaseUrlValidation {
  const checks: ProductionDatabaseUrlChecks = {
    databaseUrlPresent: typeof value === "string" && value.length > 0,
    hasSurroundingWhitespace: typeof value === "string" && value.trim() !== value,
    hasPostgresScheme: typeof value === "string" && /^postgres(?:ql)?:\/\//i.test(value),
    urlParsingSucceeded: false,
    hasPostgresProtocol: typeof value === "string" && /^postgres(?:ql)?:\/\//i.test(value.trim()),
    hasRenderHostnameSuffix: false,
    hasValidDatabaseName: false,
    hasValidDatabaseNameEncoding: false,
    portValid: false,
    queryParametersAllowed: false,
    hasDuplicateQueryParameters: false,
    hasUrlFragment: typeof value === "string" && value.includes("#"),
    validationSucceeded: false,
  };

  let failure: DatabaseUrlValidationFailure | undefined;
  const reject = (category: DatabaseUrlFailureCategory, message: string) => {
    failure ??= new DatabaseUrlValidationFailure(category, message);
  };

  if (typeof value !== "string" || value.length === 0) {
    reject("database-url-malformed", "DATABASE_URL is required for the production admin bootstrap.");
    return { checks, failure };
  }
  if (checks.hasSurroundingWhitespace) {
    reject("database-url-whitespace", "DATABASE_URL must not contain surrounding whitespace.");
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(value);
    checks.urlParsingSucceeded = true;
  } catch {
    if (getExplicitPortValidity(value) === false) {
      reject("database-url-port", "DATABASE_URL must use a valid port.");
    } else {
      reject("database-url-malformed", "DATABASE_URL must be a valid PostgreSQL URL.");
    }
    return { checks, failure };
  }

  checks.hasPostgresProtocol = databaseUrl.protocol === "postgres:" || databaseUrl.protocol === "postgresql:";
  checks.hasRenderHostnameSuffix = databaseUrl.hostname.length > ".render.com".length
    && databaseUrl.hostname.endsWith(".render.com");
  checks.portValid = getExplicitPortValidity(value) !== false;
  checks.hasUrlFragment ||= Boolean(databaseUrl.hash);

  let databaseName: string | undefined;
  try {
    databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
    checks.hasValidDatabaseNameEncoding = true;
  } catch {
    reject("database-url-encoding", "DATABASE_URL database name encoding is invalid.");
  }
  checks.hasValidDatabaseName = Boolean(databaseName) && databaseName !== testDatabaseName;

  const queryParameterNames = new Set<string>();
  checks.queryParametersAllowed = true;
  for (const [name, parameterValue] of databaseUrl.searchParams) {
    if (queryParameterNames.has(name)) {
      checks.hasDuplicateQueryParameters = true;
      checks.queryParametersAllowed = false;
      continue;
    }
    queryParameterNames.add(name);

    const allowedParameter = (name === "sslmode" && parameterValue === "require")
      || (name === "schema" && parameterValue === "public");
    if (!allowedParameter) {
      checks.queryParametersAllowed = false;
    }
  }

  if (!checks.hasPostgresProtocol) {
    reject("database-url-protocol", "DATABASE_URL must be a valid PostgreSQL URL.");
  } else if (!checks.hasRenderHostnameSuffix) {
    reject("database-url-hostname", "DATABASE_URL must target a Render PostgreSQL database.");
  } else if (!checks.portValid) {
    reject("database-url-port", "DATABASE_URL must use a valid port.");
  } else if (checks.hasUrlFragment) {
    reject("database-url-fragment", "DATABASE_URL fragments are not allowed.");
  } else if (!checks.hasValidDatabaseNameEncoding) {
    reject("database-url-encoding", "DATABASE_URL database name encoding is invalid.");
  } else if (!checks.hasValidDatabaseName) {
    reject("database-url-database", databaseName === testDatabaseName
      ? "DATABASE_URL must not target the test database."
      : "DATABASE_URL must include a database name.");
  } else if (!checks.queryParametersAllowed) {
    reject("database-url-query", "DATABASE_URL query parameters are not allowed.");
  }

  checks.validationSucceeded = failure === undefined;
  return checks.validationSucceeded
    ? { checks, connectionString: value }
    : { checks, failure };
}

export function getValidatedProductionDatabaseUrl(value: string | undefined): string {
  const validation = validateProductionDatabaseUrl(value);
  if (validation.connectionString === undefined) {
    throw validation.failure
      ?? new DatabaseUrlValidationFailure("database-url-malformed", "DATABASE_URL is invalid or rejected.");
  }
  return validation.connectionString;
}

export function reportDatabaseUrlDiagnostic(): boolean {
  const { checks } = validateProductionDatabaseUrl(process.env.DATABASE_URL);
  console.log(JSON.stringify(checks));
  return checks.validationSucceeded;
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

function sanitizeDiagnosticMessage(message: string, secrets: Array<string | undefined>): string {
  let sanitized = message;
  for (const secret of secrets.filter((value): value is string => Boolean(value)).sort((left, right) => right.length - left.length)) {
    sanitized = sanitized.split(secret).join("[REDACTED]");
  }

  return sanitized
    .replace(/\b[a-z][a-z\d+.-]*:\/\/[^\s"'`<>]+/gi, "[REDACTED]")
    .replace(
      /\b([A-Z0-9_]*(?:PASSWORD|PASSWD|PASSPHRASE|PWD|SECRET|TOKEN|API[_-]?KEY|PRIVATE[_-]?KEY|AUTHORIZATION|CREDENTIAL|CONNECTION[_-]?STRING|DATABASE[_-]?URL)[A-Z0-9_]*)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[REDACTED]",
    )
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .slice(0, 500);
}

function reportBootstrapError(
  stage: string,
  error: unknown,
  secrets: Array<string | undefined>,
): void {
  const errorName = error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,79}$/.test(error.name)
    ? error.name
    : "UnknownError";
  const rawCode = typeof error === "object" && error !== null
    ? Reflect.get(error, "code")
    : undefined;
  const prismaErrorCode = typeof rawCode === "string" && /^P\d{4}$/.test(rawCode)
    ? rawCode
    : undefined;
  const message = error instanceof Error
    ? sanitizeDiagnosticMessage(error.message, secrets)
    : "A non-Error value was thrown.";

  console.error("Temporary production admin bootstrap diagnostic", {
    stage,
    errorName,
    prismaErrorCode,
    message,
  });
}

export async function bootstrapProductionAdmin(
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  const { connectionString, email, password } = validateBootstrapEnvironment(environment);
  let prisma: PrismaClient | undefined;
  let failure: ProductionBootstrapFailure | undefined;
  let passwordHash: string | undefined;
  let stage = "adapter-construction";
  const diagnosticSecrets = [connectionString, email, password];

  try {
    const adapter = new PrismaPg({ connectionString });
    stage = "client-construction";
    prisma = new PrismaClient({ adapter });

    stage = "user.lookup";
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new ProductionBootstrapFailure("existing-email", "A user with this email already exists; no changes were made.");
    }

    stage = "password.hash";
    passwordHash = await bcrypt.hash(password, bcryptWorkFactor);
    diagnosticSecrets.push(passwordHash);

    stage = "user.create";
    await prisma.user.create({
      data: { email, passwordHash, role: "ADMIN" },
      select: { id: true, email: true, role: true },
    });
  } catch (error) {
    if (!(error instanceof ProductionBootstrapFailure)) {
      reportBootstrapError(stage, error, diagnosticSecrets);
    }
    failure = categorizePrismaFailure(error);
  } finally {
    if (prisma) {
      stage = "prisma.disconnect";
      try {
        await prisma.$disconnect();
      } catch (error) {
        if (!(error instanceof ProductionBootstrapFailure)) {
          reportBootstrapError(stage, error, diagnosticSecrets);
        }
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
  if (process.argv.includes("--diagnose-url")) {
    if (!reportDatabaseUrlDiagnostic()) {
      process.exitCode = 1;
    }
  } else {
    runProductionAdminBootstrap(process.env).then((succeeded) => {
      if (!succeeded) {
        process.exitCode = 1;
      }
    });
  }
}
