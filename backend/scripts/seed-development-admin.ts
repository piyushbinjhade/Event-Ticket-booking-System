import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { registerSchema } from "../src/modules/auth/auth.schema.js";
import { pathToFileURL } from "node:url";

const bcryptWorkFactor = 12;
const expectedDatabase = "event_ticket_booking";
const allowedHosts = new Set(["localhost", "127.0.0.1"]);

export function getValidatedDevelopmentDatabaseUrl(value: string | undefined): string {
  if (!value) {
    throw new Error("DATABASE_URL is required for the development admin seed.");
  }

  let databaseUrl: URL;
  try {
    databaseUrl = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (databaseUrl.protocol !== "postgres:" && databaseUrl.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use PostgreSQL.");
  }

  if (!allowedHosts.has(databaseUrl.hostname)) {
    throw new Error("DATABASE_URL host must be localhost or 127.0.0.1.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (databaseName !== expectedDatabase) {
    throw new Error("DATABASE_URL database must be event_ticket_booking.");
  }

  if (databaseUrl.hash) {
    throw new Error("DATABASE_URL must be a valid PostgreSQL URL.");
  }

  const queryParameters = [...databaseUrl.searchParams.entries()];
  const queryParameterNames = new Set<string>();
  for (const [name] of queryParameters) {
    if (queryParameterNames.has(name)) {
      throw new Error("DATABASE_URL query parameters are not allowed.");
    }
    queryParameterNames.add(name);
  }

  for (const [name, parameterValue] of queryParameters) {
    if (name !== "schema" || parameterValue !== "public") {
      throw new Error("DATABASE_URL query parameters are not allowed.");
    }
  }

  return value;
}

function getAdminCredentials(environment: Record<string, string | undefined>) {
  const suppliedEmail = environment.DEV_ADMIN_EMAIL;
  if (!suppliedEmail?.trim()) {
    throw new Error("DEV_ADMIN_EMAIL is required.");
  }

  const email = suppliedEmail.trim().toLowerCase();
  if (!registerSchema.shape.email.safeParse(email).success) {
    throw new Error("DEV_ADMIN_EMAIL must be a valid email address.");
  }

  const password = environment.DEV_ADMIN_PASSWORD;
  if (!password) {
    throw new Error("DEV_ADMIN_PASSWORD is required.");
  }

  if (!registerSchema.shape.password.safeParse(password).success) {
    throw new Error("DEV_ADMIN_PASSWORD must be at least 8 characters.");
  }

  return { email, password };
}

export async function seedDevelopmentAdmin(
  environment: Record<string, string | undefined> = process.env,
): Promise<void> {
  const connectionString = getValidatedDevelopmentDatabaseUrl(environment.DATABASE_URL);
  const { email, password } = getAdminCredentials(environment);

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

    console.log("Development admin account created.");
  } finally {
    await prisma.$disconnect();
  }
}

function isDirectExecution(): boolean {
  return process.argv[1] !== undefined
    && import.meta.url === pathToFileURL(process.argv[1]).href;
}

if (isDirectExecution()) {
  seedDevelopmentAdmin(process.env).catch(() => {
    console.error("Development admin seed failed.");
    process.exitCode = 1;
  });
}
