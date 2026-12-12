import { describe, expect, it } from "vitest";
import { getValidatedTestDatabaseUrl } from "../../config/test-database-safety.js";

const localTestUrl =
  "postgresql://ticket_user:unit-test-secret@localhost:5432/event_ticket_booking_test";

describe("getValidatedTestDatabaseUrl", () => {
  it("accepts the explicitly configured local test database", () => {
    const result = getValidatedTestDatabaseUrl({
      TEST_DATABASE_URL: localTestUrl,
    });

    expect(result.hostname).toBe("localhost");
    expect(result.pathname).toBe("/event_ticket_booking_test");
  });

  it("accepts a valid PostgreSQL URL without query parameters", () => {
    const result = getValidatedTestDatabaseUrl({
      TEST_DATABASE_URL: localTestUrl,
    });

    expect(result.search).toBe("");
  });

  it("accepts the IPv4 loopback host", () => {
    const result = getValidatedTestDatabaseUrl({
      TEST_DATABASE_URL:
        "postgres://ticket_user:unit-test-secret@127.0.0.1:5432/event_ticket_booking_test",
    });

    expect(result.hostname).toBe("127.0.0.1");
  });

  it("requires TEST_DATABASE_URL and never falls back to DATABASE_URL", () => {
    const environment: NodeJS.ProcessEnv = {
      DATABASE_URL: localTestUrl,
    };

    expect(() => getValidatedTestDatabaseUrl(environment)).toThrow(
      /TEST_DATABASE_URL/,
    );
  });

  it("rejects malformed connection strings", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({ TEST_DATABASE_URL: "not-a-url" }),
    ).toThrow(/valid PostgreSQL URL/);
  });

  it("rejects URL fragments", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL: `${localTestUrl}#unexpected-fragment`,
      }),
    ).toThrow(/URL fragments are not allowed/);
  });

  it("rejects query parameters not required by the test database setup", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL: `${localTestUrl}?sslmode=require`,
      }),
    ).toThrow(/query parameters are not allowed/);
  });

  it("rejects non-PostgreSQL protocols", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL:
          "mysql://ticket_user:unit-test-secret@localhost:5432/event_ticket_booking_test",
      }),
    ).toThrow(/PostgreSQL URL/);
  });

  it("rejects hosts outside the local allowlist", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL:
          "postgresql://ticket_user:unit-test-secret@db.example.com:5432/event_ticket_booking_test",
      }),
    ).toThrow(/local host/);
  });

  it("rejects development or production database names", () => {
    expect(() =>
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL:
          "postgresql://ticket_user:unit-test-secret@localhost:5432/event_ticket_booking",
      }),
    ).toThrow(/event_ticket_booking_test/);
  });

  it("does not include URL credentials in validation errors", () => {
    let errorMessage = "";

    try {
      getValidatedTestDatabaseUrl({
        TEST_DATABASE_URL:
          "postgresql://ticket_user:do-not-print-this@remote.example:5432/event_ticket_booking_test",
      });
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }

    expect(errorMessage).not.toContain("do-not-print-this");
    expect(errorMessage).not.toContain("ticket_user");
  });

  it("does not expose credentials when rejecting fragments or query parameters", () => {
    const invalidUrls = [
      `${localTestUrl.replace("unit-test-secret", "fragment-secret")}#fragment`,
      `${localTestUrl.replace("unit-test-secret", "query-secret")}?sslmode=require`,
    ];

    for (const connectionString of invalidUrls) {
      let errorMessage = "";

      try {
        getValidatedTestDatabaseUrl({ TEST_DATABASE_URL: connectionString });
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : String(error);
      }

      expect(errorMessage).not.toContain("fragment-secret");
      expect(errorMessage).not.toContain("query-secret");
      expect(errorMessage).not.toContain("ticket_user");
    }
  });
});
