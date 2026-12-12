const allowedHosts = new Set(["localhost", "127.0.0.1"]);
const requiredDatabaseName = "event_ticket_booking_test";

type TestDatabaseEnvironment = {
  TEST_DATABASE_URL?: string;
};

/**
 * Returns a validated local test database URL without consulting DATABASE_URL.
 * Keep this check ahead of any integration-test database client or destructive action.
 */
export function getValidatedTestDatabaseUrl(
  environment: TestDatabaseEnvironment,
): URL {
  const connectionString = environment.TEST_DATABASE_URL;

  if (!connectionString?.trim()) {
    throw new Error("TEST_DATABASE_URL is required for database integration tests.");
  }

  if (connectionString.includes("#")) {
    throw new Error("TEST_DATABASE_URL URL fragments are not allowed.");
  }

  if (connectionString.includes("?")) {
    throw new Error("TEST_DATABASE_URL query parameters are not allowed.");
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL URL.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("TEST_DATABASE_URL must use a PostgreSQL URL protocol.");
  }

  if (!allowedHosts.has(url.hostname.toLowerCase())) {
    throw new Error("TEST_DATABASE_URL must use an allowed local host.");
  }

  let databaseName: string;
  try {
    databaseName = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error("TEST_DATABASE_URL must name event_ticket_booking_test.");
  }

  if (
    databaseName !== requiredDatabaseName ||
    databaseName.includes("/") ||
    url.pathname.slice(1).includes("/")
  ) {
    throw new Error("TEST_DATABASE_URL must name event_ticket_booking_test.");
  }

  return url;
}
