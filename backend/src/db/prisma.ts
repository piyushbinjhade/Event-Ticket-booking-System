import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: PrismaClient;
};

let selectedPrismaClient: PrismaClient | undefined;
let productionPrismaClient: PrismaClient | undefined;

export function setPrismaClientForIntegrationTests(
  client: PrismaClient,
): void {
  selectedPrismaClient = client;
}

export function getPrismaClient(): PrismaClient {
  if (selectedPrismaClient) {
    return selectedPrismaClient;
  }

  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }

  if (process.env.NODE_ENV === "production" && productionPrismaClient) {
    return productionPrismaClient;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set before creating the Prisma client.");
  }

  const adapter = new PrismaPg({ connectionString });
  const client = new PrismaClient({ adapter });

  if (process.env.NODE_ENV === "production") {
    productionPrismaClient = client;
  } else {
    globalForPrisma.prisma = client;
  }

  return client;
}
