# Working Rules

These rules apply to all work in this repository and take precedence over convenience.

## Test-driven development

- Work strictly test first. For each behavior, write the failing tests, run them, show the failures, and stop for the user's review. Implement only after the user approves those failing tests.
- Never edit a test merely to make it pass. Change tests only when the requirement or test itself is demonstrably wrong, and explain the reason.
- Work on one module at a time: auth, then events, then bookings. Do not generate the whole application at once.
- Before finishing an approved implementation task, run the relevant tests and TypeScript check and report their results.

## Architecture and code

- Keep routes, controllers, services, and database access in separate layers. Put business decisions in services and persistence operations in a database/repository layer.
- Use domain errors and consistent HTTP status codes: 400 for invalid input, 401 for missing/invalid authentication, 403 for forbidden actions, 404 for missing resources, and 409 for conflicts such as duplicate event codes or insufficient seats.
- Keep money in integer paise in the database and API. Convert to rupees only for display.
- Store and exchange timestamps as timezone-aware UTC instants; render them in `Asia/Kolkata` in the UI.
- Keep event seat counts under the invariants in `docs/ARCHITECTURE.md`. Do not accept seat-count fields in the event update endpoint.
- Never print or commit secrets. Use an ignored `.env` for local secrets and a `.env.example` containing names and safe placeholders only.

## Git and AI use

- The user controls all Git operations. Never initialize Git, change remotes, commit, push, or rewrite history.
- The user adds appropriate `Co-authored-by` trailers to AI-assisted commits.
- Preserve complete, original AI conversation exports in the required `prompts/` tool folders. Do not summarize, edit, or fabricate conversation history. Redact only credentials, personal information, or local paths as allowed by the assessment.
- Keep the README's My AI Usage section accurate and specific to the tools actually used. The mandatory heading must be exactly `My AI Usage` and must honestly explain the actual AI tools used, their contributions, and the user's reflection on AI-assisted development.

## CI

- The initial GitHub Actions workflow must run backend steps only: dependency installation, database migration, lint, TypeScript checks, backend tests and backend build.
- Frontend test, lint, typecheck and build steps must be added after the frontend exists.

## Scope and completion

- Follow `docs/ASSIGNMENT.md` as the business and submission source of truth, and `docs/ARCHITECTURE.md` for the accepted design.
- Do not begin implementation until the user has explicitly approved the architecture and the failing tests for the current module.
- Report commands run and their actual results; do not claim checks that were not run.
