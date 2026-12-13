# Event Ticket Booking System

A full-stack event ticket booking application with a TypeScript/Express API, PostgreSQL persistence, JWT authentication, and a React single-page frontend. Users can discover upcoming events and manage their bookings; administrators can manage events and ticket capacity.

## Features

- Email/password registration and login with bcrypt password hashing and JWT authentication.
- Public registration always creates a `USER`; admin privileges are assigned only through trusted operational tooling.
- Authenticated upcoming-event listing and search by name, venue, category, date range, and price range.
- Admin event creation, editing, soft deletion, and seat additions.
- Booking creation and cancellation with owner checks, price snapshots, and transactional seat accounting.
- Money is exchanged and stored as integer paise; the UI formats amounts for display.
- Event times are stored as timezone-aware instants and displayed in `Asia/Kolkata`.
- Separate admin login UI at `/admin/login`; backend authorization remains authoritative.
- Vercel SPA rewrite configuration for direct navigation to frontend routes.

## Technology

- **Backend:** Node.js 24, TypeScript, Express 5, Prisma 7, PostgreSQL, Zod, JWT, bcrypt.
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, React Router.
- **Testing:** Vitest, Supertest, React Testing Library, and PostgreSQL integration tests.

The backend follows routes → controllers → services → repositories, with Prisma as the persistence layer. PostgreSQL migrations are under `backend/prisma/migrations/`.

## Requirements

- Node.js 24 and npm.
- PostgreSQL (the project has been exercised with PostgreSQL 18).
- Git.

Create two local databases: `event_ticket_booking` for development and `event_ticket_booking_test` for integration tests. For example, where PostgreSQL command-line tools are on `PATH`:

```powershell
createdb event_ticket_booking
createdb event_ticket_booking_test
```

## Local setup

### Backend

From the repository root:

```powershell
Set-Location backend
npm.cmd ci
Copy-Item .env.example .env
```

Edit `backend/.env` with local PostgreSQL credentials. Set `DATABASE_URL` to the development database and `TEST_DATABASE_URL` to the local `event_ticket_booking_test` database. Replace the `JWT_SECRET` placeholder with a private random value of at least 32 characters. `FRONTEND_ORIGIN` is the exact frontend origin used by production CORS; local development allows `http://localhost:5173`.

Apply the development migration and start the API:

```powershell
npm.cmd run prisma:migrate:dev
npm.cmd run dev
```

Before running integration tests, apply the migrations to the local test database as well. Temporarily point `DATABASE_URL` in `backend/.env` to the same local `event_ticket_booking_test` URL configured as `TEST_DATABASE_URL`, then run `npm.cmd run prisma:migrate:deploy` from `backend/`. Restore the development `DATABASE_URL` afterwards. The integration runner reads `TEST_DATABASE_URL` directly and rejects non-local hosts or any database other than `event_ticket_booking_test`.

The API listens on port `3000` by default. `PORT` can override it. The health endpoint is `GET /health`.

### Frontend

In another terminal, from the repository root:

```powershell
Set-Location frontend
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run dev
```

`VITE_API_BASE_URL` defaults to `http://localhost:3000`. The Vite development server prints the frontend URL (normally `http://localhost:5173`).

### Admin accounts

Use the development-only seed script only with the local development database and its required `DEV_ADMIN_EMAIL` and `DEV_ADMIN_PASSWORD` process variables:

```powershell
Set-Location backend
npm.cmd run seed:admin
```

Set `DEV_ADMIN_EMAIL` and `DEV_ADMIN_PASSWORD` as process-local variables before invoking the seed; do not save them in files or commit them. The seed script validates a local development database URL and refuses to modify an existing account. For the one-time production procedure, required confirmation, safe PowerShell environment cleanup, and the optional direct-`pg` alternative (`npm.cmd run bootstrap:admin:direct`), see [docs/PRODUCTION_ADMIN_BOOTSTRAP.md](./docs/PRODUCTION_ADMIN_BOOTSTRAP.md). There is no public admin-creation endpoint.

## API overview

All API routes are under `/api`. Event and booking routes require a JWT bearer token. Admin event mutations additionally require the `ADMIN` role.

| Method | Path | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public | Register a `USER` and return a token. |
| `POST` | `/api/auth/login` | Public | Authenticate and return a token and safe user profile. |
| `GET` | `/api/events` | Authenticated | List upcoming, non-deleted events with pagination. |
| `GET` | `/api/events/search` | Authenticated | Search upcoming events. Supports `name`, `venue`, `category`, `startDate`, `endDate`, `minPricePaise`, `maxPricePaise`, `page`, and `pageSize`. |
| `POST` | `/api/events` | Admin | Create an event. |
| `PUT` | `/api/events/:id` | Admin | Update event details; seat-count fields are not accepted. |
| `DELETE` | `/api/events/:id` | Admin | Soft-delete an event and retain its booking history. |
| `POST` | `/api/events/:id/add-seats` | Admin | Add seats to an event. |
| `POST` | `/api/events/:id/book` | Authenticated | Book a positive integer number of tickets. |
| `GET` | `/api/bookings/me` | Authenticated | List the caller's bookings with pagination. |
| `POST` | `/api/bookings/:id/cancel` | Authenticated owner | Cancel an eligible booking before the event starts. |

Search dates must be ISO datetimes with a timezone offset or `Z`; price filters are integer paise. Event codes are unique. Booking requests for past events, insufficient seats, invalid ticket counts, and repeated or late cancellations are rejected. Cancellation is restricted to the booking owner. Seat changes and booking state changes use database transactions to preserve seat availability under concurrent booking requests.

## Tests and checks

Results below were run against the current working tree:

| Area | Command (from the relevant package directory) | Result |
|---|---|---|
| Backend unit tests | `npm.cmd run test` | 12 files, 132 tests passed |
| Backend integration tests | `npm.cmd run test:integration` | 3 files, 77 tests passed against the configured local test database |
| Backend TypeScript | `npm.cmd run typecheck` | Passed |
| Backend production build | `npm.cmd run build` | Passed; Prisma Client generated and TypeScript build completed |
| Frontend tests | `npm.cmd run test` | 7 files, 85 tests passed |
| Frontend TypeScript | `npm.cmd run typecheck` | Passed |
| Frontend production build | `npm.cmd run build` | Passed |

No lint script is currently defined in either package, so lint was not run. The integration-test setup reads `TEST_DATABASE_URL` and validates that it points to the local `event_ticket_booking_test` database; it does not fall back to `DATABASE_URL`.

## Deployment

### Render backend

- Configure the service root directory as `backend`.
- Use Node.js 24, `npm ci` for installation, `npm run build` for the build command, and `npm start` to start the service.
- Set `DATABASE_URL` to the Render PostgreSQL connection for the backend, `JWT_SECRET` to a private value of at least 32 characters, and `FRONTEND_ORIGIN` to the exact deployed frontend origin.
- Apply committed migrations with `npm run prisma:migrate:deploy` as a deployment migration step.
- Do not use the development seed script in production. Follow the dedicated production bootstrap runbook for one-time admin setup.

### Vercel frontend

- Set the project root directory to `frontend`, build with `npm run build`, and use `dist` as the output directory.
- Set `VITE_API_BASE_URL` to the deployed backend origin.
- `frontend/vercel.json` rewrites SPA paths to `/index.html`.

The repository does not verify dashboard-level Render/Vercel settings or the deployed admin login flow. In particular, confirm Vercel's Root Directory and all production environment values in their dashboards before relying on a deployment.

## Screenshots

Screenshots are not included yet. Add genuine captures of the finished application under `docs/screenshots/` and link them here; no placeholder images are presented as application screenshots.

## Submission readiness

- **Implemented:** Backend auth, event and booking APIs; database-backed persistence; frontend user/admin flows; role authorization; transaction-backed booking/cancellation; local setup and test results.
- **Requires user action:** Add original full ChatGPT, Codex, and Copilot conversation exports under `prompts/` in the assessment-required unedited format. The folders are prepared, but exports were not available in this checkout.
- **Not applicable:** Claude was not used for this assessment; no Claude history is claimed or fabricated.
- **Requires user action:** Capture and add real UI screenshots.
- **Requires manual verification:** Confirm the fresh-repository/first-commit requirement, commit history and AI co-author trailers, deployed Render/Vercel environment values, Vercel Root Directory, and live production admin login. No commits or production database operations were performed as part of this documentation and verification work.
- **Not configured:** No GitHub Actions workflow or lint command is present in the repository.

## My AI Usage

The AI tools used during this assessment were:

- **ChatGPT (OpenAI):** Assignment analysis, architecture and implementation planning, debugging assistance, technical discussions, prompt preparation, and documentation.
- **OpenAI Codex:** Assistance with backend setup and initial development tasks.
- **GitHub Copilot:** Code and test development assistance, repository-level changes, and documentation support.

I reviewed the suggestions and remain responsible for validating the implementation, running tests, reviewing the code, and ensuring that the final submission meets the assignment requirements.

AI helped me work more efficiently by breaking the assignment into manageable tasks, clarifying the architecture, suggesting implementation approaches, helping me investigate errors, and speeding up test planning and documentation.

However, I did not rely on AI-generated output without reviewing it. I personally studied the assignment requirements and architecture, checked the authentication and role-based access flow, reviewed the database and API design, and examined the suggested code changes and tests. I also ran the relevant commands and checked their actual outputs, including database migrations and the deployed backend health endpoint.

I made the final technical decisions myself and paid attention to security requirements, especially admin authorization, database configuration, and protecting credentials. When something could not be verified, such as the production admin login issue, I treated it as unresolved rather than claiming it was fixed.

Overall, AI acted as a development assistant that helped me save time and explore solutions, while I remained responsible for understanding, reviewing, and validating the work.
