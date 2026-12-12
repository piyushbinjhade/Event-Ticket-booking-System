import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/prisma/client.js";
import { getValidatedTestDatabaseUrl } from "../../config/test-database-safety.js";
import { setPrismaClientForIntegrationTests } from "../../db/prisma.js";

const testDatabaseUrl = getValidatedTestDatabaseUrl(process.env);
const adapter = new PrismaPg({
  connectionString: testDatabaseUrl.toString(),
});

export const testPrisma = new PrismaClient({ adapter });
setPrismaClientForIntegrationTests(testPrisma);
