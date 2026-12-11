# Event Ticket Booking System — Architecture Plan

This is a planning document, not an implementation. `docs/ASSIGNMENT.md` remains the assessment's source of truth. No application code, dependencies, migrations, or Git history are changed in this planning phase.

## Workspace and foundation findings

- The complete assignment is present at `docs/ASSIGNMENT.md` and was read in full.
- Local project path: `C:\Event Ticket Booking System`. Verified environment: Node.js v24.1.0, npm 11.3.0, Git 2.52.0, PostgreSQL 18.6. The `postgresql-x64-18` Windows service is running; PostgreSQL at `localhost:5432` accepts connections. `psql` is available after adding the PostgreSQL bin directory to PATH.
- The GitHub repository [Event-Ticket-Booking-System](https://github.com/piyushbinjhade/Event-Ticket-Booking-System) is reported empty. The supplied verification says the local folder has no Git initialization, although a `.git` directory is visible in the current workspace; this discrepancy should be resolved by the user before Git work. The user controls all Git operations: do not initialize Git, change remotes, commit, push, or rewrite history. The user will make the first documentation commit after reviewing this corrected architecture.
- During foundation, inspect the installed stable Prisma version and use its supported configuration filename. Import `dotenv/config`, configure the PostgreSQL driver adapter, and keep exactly one Prisma configuration file. Verify `prisma generate` and `prisma migrate dev` discover that file successfully, then verify a PostgreSQL connection, successful migration, and real query before application features begin.

## Fixed stack and repository layout

Use the requested stack only: Node.js 24, TypeScript, Express, PostgreSQL 18, Prisma ORM 7 with `pg` and `@prisma/adapter-pg`, Zod, JWT, bcrypt; React, Vite, TypeScript, Tailwind; Vitest, Supertest, React Testing Library, and PostgreSQL integration tests; GitHub Actions. No Docker, MongoDB, Redis, microservices, or unnecessary dependencies.

Proposed layout:

```text
.
├── AGENTS.md
├── README.md
├── package.json                 # workspace scripts/dependency coordination, if useful
├── package-lock.json
├── .env.example
├── .gitignore
├── .github/workflows/ci.yml
├── docs/
│   ├── ASSIGNMENT.md
│   └── ARCHITECTURE.md
├── prompts/
│   ├── chatgpt/
│   ├── claude/
│   ├── codex/
│   └── copilot/
├── backend/
│   ├── package.json
│   ├── <Prisma configuration file supported by installed stable version>
│   ├── prisma/schema.prisma
│   ├── prisma/migrations/
│   ├── src/
│   │   ├── app.ts
│   │   ├── server.ts
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── errors/
│   │   ├── modules/{auth,events,bookings}/
│   │   │   ├── *.routes.ts
│   │   │   ├── *.controller.ts
│   │   │   ├── *.service.ts
│   │   │   ├── *.repository.ts
│   │   │   └── *.schema.ts
│   │   └── db/
│   └── tests/{integration,helpers}/
└── frontend/
    ├── package.json
    └── src/{api,auth,components,features,pages,types}/
```

The exact workspace/package arrangement can be selected during foundation, but keep backend and frontend dependencies and TypeScript settings understandable. Generated Prisma Client belongs in the backend's intended generated location and is not hand-edited. ESM settings must agree across Node, TypeScript, scripts, Prisma config, and imports. Use exactly one Prisma config file supported by the pinned stable Prisma 7 version, import `dotenv/config` there, and configure the PostgreSQL driver adapter at client construction. Do not duplicate datasource configuration across competing config files.

## Data model and invariants

Use PostgreSQL with Prisma migrations. IDs can be UUIDs. Define enums for `UserRole` (`USER`, `ADMIN`), event categories (the supported assessment examples, with a deliberate extensibility choice), and booking status (`CONFIRMED`, `CANCELLED`). Persist timestamps as PostgreSQL `TIMESTAMPTZ`; Prisma `DateTime` fields should use the matching native timestamp type.

| Model | Fields and constraints |
|---|---|
| `User` | `id`, unique normalized `email`, `passwordHash`, `role` defaulting to `USER`, `createdAt`; never accept role elevation from public registration. |
| `Event` | `id`, unique `eventCode` (unique constraint; may be changed through authorized PUT if the replacement is unused), `name`, `venue`, `category`, `startsAt`, `ticketPricePaise` (integer, nonnegative), `totalSeats` (positive integer), `availableSeats` (integer, bounded 0..totalSeats), nullable `deletedAt`, timestamps. |
| `Booking` | `id`, `userId`, `eventId`, positive integer `tickets`, `ticketPricePaise` snapshot, `totalPricePaise`, `bookedAt`, `status`; FK relations and indexes for user/event/status lookups. |

Add database-level checks for nonnegative price, positive ticket count, nonnegative totals and seat bounds where supported by the selected Prisma migration workflow (add SQL constraints in migrations if Prisma schema cannot express them). Unique event code and foreign keys are database-enforced. `totalPricePaise` is computed server-side from the integer price snapshot and ticket quantity, with overflow/maximum input checks; never trust client-supplied totals.

The cross-table invariant is:

```text
Event.totalSeats = Event.availableSeats + SUM(Booking.tickets WHERE status = CONFIRMED)
```

A normal SQL `CHECK` cannot aggregate child rows, so maintain this invariant through the transaction protocol and audit it in integration tests. Booking decrements availability and inserts the confirmed booking atomically. Cancellation transitions exactly one confirmed booking to cancelled and restores exactly its ticket count atomically. Adding `n` seats adds `n` to both `totalSeats` and `availableSeats`. Event `PUT` schema rejects `totalSeats` and `availableSeats` as unexpected fields (strict Zod object), rather than silently ignoring them. Capacity is never decreased through these APIs; thus it cannot be reduced below confirmed bookings. Event deletion is soft: set `deletedAt`, preserve booking history and event details, and never physically delete an event with booking history. Exclude deleted events from upcoming lists and search, prevent new bookings, and reject PUT/add-seats for deleted events. Existing bookings retain their event details and remain cancellable by eligible owners before event start.

## API contract

All routes are rooted at `/api`. JSON errors have a consistent shape, for example `{ "error": { "code": "INSUFFICIENT_SEATS", "message": "..." } }`. Zod validates params, query, and bodies at the boundary. All event routes, including list and search, require a valid JWT. All booking routes require a valid JWT. Auth register/login are public.

| Method and path | Auth / role | Behavior |
|---|---|---|
| `POST /api/auth/register` | Public | Validate email/password; hash password with bcrypt; always create `USER`; never accept public `ADMIN` role. Return safe user data and JWT (or document a login-after-register flow consistently). |
| `POST /api/auth/login` | Public | Verify credentials with bcrypt; return signed JWT and safe user profile; generic invalid-credentials response. |
| `GET /api/events` | Any authenticated user | List upcoming non-deleted events (`startsAt > now` in UTC), with bounded pagination and stable ordering. |
| `GET /api/events/search` | Any authenticated user | Upcoming non-deleted events filtered by optional name, venue, category, start/end date, min/max price in paise; validate ranges, paginate, parameterize through Prisma. |
| `POST /api/events` | Admin | Create event; validate fields and timezone-aware ISO 8601 start; initialize `availableSeats = totalSeats`; unique event code conflict gives 409. |
| `PUT /api/events/:id` | Admin | Update allowed event details only; eventCode may change if the new value is unused. Strict body rejects seat fields; return 404 if absent or deleted and 409 for duplicate code. Define whether updating past events is disallowed at service validation; booking eligibility always checks current start time. |
| `DELETE /api/events/:id` | Admin | Set `deletedAt` (soft delete) and preserve booking and event history; 404 when absent. |
| `POST /api/events/:id/add-seats` | Admin | Positive whole `seats`; atomically add to both total and available; 404 if absent or deleted. |
| `POST /api/events/:id/book` | Authenticated user | Positive whole `tickets`; reject past or deleted event (409), missing event (404), or insufficient seats (409); save price snapshot, computed total, timestamp, confirmed status; return booking. |
| `GET /api/bookings/me` | Authenticated user | Return only caller's bookings, with event details needed by UI; paginate and stable order. |
| `POST /api/bookings/:id/cancel` | Authenticated user, owner only | 404 for missing booking; 403 for another user's booking; 409 if already cancelled or event has started; atomically mark cancelled and restore seats. |

Event create/update/list responses expose money as integer paise with names such as `ticketPricePaise`; booking responses include both snapshot and `totalPricePaise`. All input dates must be ISO 8601 including an explicit timezone offset or `Z`; serialize output timestamps in UTC ISO format. Frontend formatting converts paise to rupees and timestamps to `Asia/Kolkata`.

## Authentication, authorization, and security

Use a Zod-validated register/login flow, bcrypt password hashing with an appropriate work factor, and JWT verification middleware. Keep JWT signing secret and database URLs in environment variables, validate required configuration at startup, and provide only safe placeholders in `.env.example`. Never return hashes or log tokens/passwords. Use an explicit role guard after authentication for admin routes; registration accepts no role or rejects role input, and the database default is USER. Use short, documented token expiry and a clear signing algorithm; reject malformed/expired tokens. Apply request body/query limits, pagination bounds, generic login errors, normalized email uniqueness, parameterized ORM queries, and production-safe error handling. CORS should be allowlisted for the frontend origin. Do not add dependencies without a concrete need.

Map errors consistently: 400 validation errors, 401 unauthenticated, 403 unauthorized role or booking owner, 404 missing resource, 409 uniqueness, seat availability, temporal/business-state conflict. Avoid exposing stack traces or database internals to clients.

## Transactions and concurrent booking strategy

Use PostgreSQL transactions for every operation that changes seats and bookings. A read-then-write check outside a transaction is unsafe because concurrent requests can both observe the same seats.

For booking, perform a conditional atomic decrement (`availableSeats >= requestedTickets`) and create the booking in the same transaction. Use a row lock or conditional update and check the affected row count; zero rows means insufficient seats or a concurrently deleted event (distinguish safely with a follow-up lookup if needed). Also check `startsAt > transaction-time/current UTC` within the transaction. A conditional update serializes competing decrements on the event row; at most the available capacity succeeds. Keep the transaction short.

For cancellation, lock/read the event and booking consistently, verify owner, `CONFIRMED` status and event start time, conditionally change status from CONFIRMED to CANCELLED, and increment available seats in the same transaction. Restore only when exactly one status transition succeeds. Use a consistent lock order (event then booking) across booking/cancel paths to reduce deadlocks. Add seats in a transaction with a single atomic increment of both counts. If using Prisma interactive transactions, choose an isolation/locking approach supported by the installed Prisma 7 PostgreSQL adapter; use parameterized raw SQL for row locks/conditional updates when needed. Retry only well-understood transient serialization/deadlock errors with a small bounded retry policy; never blindly retry a completed booking.

## TDD and test plan

Use Vitest and Supertest for backend unit and API integration tests; React Testing Library for frontend behavior. Keep meaningful integration assertions against actual PostgreSQL, not an in-memory substitute. Write tests first, run them to capture the failing state, then stop for user review as required in `AGENTS.md`. Implement one module at a time.

1. **Foundation:** verify Prisma Client generation, database connection, `prisma migrate dev`, migration success, and a real query. Keep schema-only foundation separate from feature behavior.
2. **Auth:** failing tests for registration/login, bcrypt hash (never plaintext), duplicate email, malformed inputs, generic bad credentials, token validity/expiry, no public ADMIN escalation, and route protection.
3. **Events:** tests that unauthenticated list/search are rejected; user can list/search upcoming only; each filter and range validation; admin-only mutations; unique event code on create and update; create seat initialization; strict rejection of seat fields on PUT; add-seats increments both counts; delete behavior with booking history.
4. **Bookings:** positive integer validation; past-event and insufficient-seat rejection without changes; stored user/event/count/price snapshot/total/time/status; owner-only cancel; before-start boundary; double cancel; exactly-once seat restoration. Include concurrent requests whose total requested seats exceed inventory and assert successful bookings never exceed capacity, available seats never go negative, and the cross-table invariant remains true.
5. **Frontend:** registration/login flows, authenticated event list and filters, rupee/timezone display, sold-out/past booking disabled state, bookings list, cancellation state, and admin controls/authorization-aware UX.
6. **End-to-end readiness:** test report with actual PostgreSQL test DB results, lint, TypeScript checks, and production build.

Use separate local development and test PostgreSQL databases and separate explicit URLs. Apply committed migrations to the test database before integration tests. Cleanup must first verify the test URL points to the expected test database (allowlist expected database name/host and refuse a development/production URL); use a transaction or deterministic truncation of only known application tables. Avoid concurrent cleanup collisions by configuring integration cleanup serially or isolating schemas/databases per worker. Never run destructive cleanup when URL validation fails.

## CI, Git, and AI history

The first GitHub Actions workflow is introduced immediately after backend foundation and runs backend-only steps on PostgreSQL 18 and Node 24: dependency installation, database migration, lint, TypeScript checks, backend tests, and backend build. Frontend test, lint, typecheck, and build steps are added only after the frontend exists. Do not make Docker part of local development; GitHub Actions may use its PostgreSQL service facility for CI.

Before any history work, inspect `git status`, remotes, and existing history. The assessment requires a fresh public repository or bundle and a first commit after receiving the assessment. The present workspace has no Git metadata, so the baseline remote/history is unavailable. Do not initialize history, change remotes, force-push, reset, or create commits without explicit user direction; the user makes all commits. AI-assisted commits must include the appropriate `Co-authored-by` trailer.

Preserve all original assessment-related ChatGPT, Claude, Codex, and Copilot histories in complete, original form under tool-specific folders `prompts/chatgpt/`, `prompts/claude/`, `prompts/codex/`, and `prompts/copilot/`. Claude history is mandatory in `prompts/claude/`. Do not fabricate, summarize, edit, or convert histories; redact only credentials, personal information, or local paths allowed by the assessment. README must have the exact heading `My AI Usage` and honestly describe actual tools used, their contributions, and the user's reflection. Include setup instructions and screenshots.

## Two-night sequence

### Night 1

1. Verify the environment and Git state; create separate development/test databases and safe environment examples.
2. Build the backend foundation and Prisma adapter/configuration, create and verify the initial Prisma migration, and verify generation, database connection, and a real query.
3. Add the initial backend-only GitHub Actions workflow.
4. Complete auth TDD and implementation, showing failing tests and stopping for user review before implementation.
5. Complete events TDD and implementation, showing failing tests and stopping for user review before implementation.

### Night 2

1. Complete booking/cancellation tests first, including PostgreSQL concurrency assertions; show failures and wait for review before implementation.
2. Build the React/Vite/Tailwind UI and API integration; add frontend tests and expand CI with frontend steps after the frontend exists.
3. Run backend tests with coverage and frontend tests with coverage. Capture actual test and coverage output and create `docs/test-report.md` with meaningful passed/failed results and coverage figures generated by those commands; never fabricate results or percentages. Link `docs/test-report.md` from README. Produce setup/API documentation, screenshots, and complete original AI exports; write the accurate README `My AI Usage` section.
4. Run final backend/frontend tests, lint, type checks, builds, and database invariant checks. The user performs all Git operations.

### Sunday morning

Reserve no more than one hour for final checks and submission only: confirm fresh-repository/bundle requirements, complete artifacts, public link or verified bundle, and final test/build results. No new feature development.

## Approval boundary

This is the architecture proposal only. Do not begin feature implementation until the user explicitly approves this plan. After approval, still follow the failing-test review gate in `AGENTS.md` before implementing each module.
