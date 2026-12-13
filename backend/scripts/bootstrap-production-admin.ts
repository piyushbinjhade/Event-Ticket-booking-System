import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { registerSchema } from "../src/modules/auth/auth.schema.js";
import { pathToFileURL } from "node:url";

const bcryptWorkFactor = 12;
const confirmationValue = "I_CONFIRM_PRODUCTION_ADMIN_BOOTSTRAP";
const testDatabaseName = "event_ticket_booking_test";

export function getValidatedProductionDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new Error("DATABASE_URL is required for the production admin bootstrap.");
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (databaseUrl.protocol !== "postgres:" && databaseUrl.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (!databaseUrl.hostname.endsWith(".render.com")) {
    throw new Error("DATABASE_URL must target a Render PostgreSQL database.");
  }

  if (value.includes("#") || databaseUrl.hash) {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (!databaseName) {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (databaseName === testDatabaseName) {
    throw new Error("DATABASE_URL must not target the test database.");
  }

  const queryParameterNames = new Set<string>();
  for (const [name, parameterValue] of databaseUrl.searchParams) {
    if (queryParameterNames.has(name)) {
      throw new Error("DATABASE_URL query parameters are not allowed.");
    }
    queryParameterNames.add(name);

    const allowedParameter = (name === "sslmode" && parameterValue === "require")
      || (name === "schema" && parameterValue === "public");
    if (!allowedParameter) {
      throw new Error("DATABASE_URL query parameters are not allowed.");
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
    throw new Error("NODE_ENV must be set to production for this bootstrap.");
  }
  if (environment.PRODUCTION_ADMIN_BOOTSTRAP_CONFIRM !== confirmationValue) {
    throw new Error("Explicit production admin bootstrap confirmation is required.");
  }

  const connectionString = getValidatedProductionDatabaseUrl(environment.DATABASE_URL);
  const credentials = getAdminCredentials(environment);
  return { connectionString, ...credentials };
}

export async function bootstrapProductionAdmin(
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  const { connectionString, email, password } = validateBootstrapEnvironment(environment);
  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      throw new Error("A user with this email already exists; no changes were made.");
    }

    const passwordHash = await bcrypt.hash(password, bcryptWorkFactor);
    await prisma.user.create({
      data: { email, passwordHash, role: "ADMIN" },
      select: { id: true, email: true, role: true },
    });

    console.log("Production admin account created.");
  } finally {
    await prisma.$disconnect();
  }
}

function isDirectExecution(): boolean {
  return process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isDirectExecution()) {
  bootstrapProductionAdmin(process.env).catch(() => {
    console.error("Production admin bootstrap failed. Verify configuration and check whether the account already exists.");
    process.exitCode = 1;
  });
}
