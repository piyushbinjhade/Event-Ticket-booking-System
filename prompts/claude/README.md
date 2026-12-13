# Claude conversation records

## Summary

**Goal:** Build the Incubyte "Event Ticket Booking System" TDD kata. It needs a backend API, a React frontend, tests, a README with "My AI Usage", and AI chat history in `prompts/`. The deadline was 13 Dec 2026, 10 PM IST.

**Your situation:** You had only two nights (11 and 12 Dec) before travelling to Bhopal for exams.

**Plan we agreed on:**
- **Stack:** Node.js, TypeScript, Express, PostgreSQL 18, Prisma 7 with the `pg` adapter, Zod, JWT and bcrypt. Frontend: React, Vite and Tailwind. Tests: Vitest, Supertest and React Testing Library. CI: GitHub Actions.
- **Tools:** VS Code, with Codex as the main agent and Copilot for small help. Docker was not required.
- **Money and dates:** Prices are stored in integer paise. Times are stored in UTC and shown in IST.
- **Seat rules:** Booking lowers `availableSeats`, cancellation raises it, and add-seats raises both totals. `PUT` cannot change seats.
- **Booking safety:** A conditional seat update inside a transaction prevents overselling. Cancellation also runs in a transaction so seats return exactly once.
- **Access:** Every event and booking endpoint needs login. Only admins can create, update or delete events and add seats. Admins come from a seed script.
- **Process:** Genuine Red-Green-Refactor commits with AI co-author trailers. Original chat histories (ChatGPT, Claude, Codex, Copilot) go in `prompts/`.
- **Schedule:** Night 1 covered setup, auth and events. Night 2 covered booking, frontend, the test report and docs. Sunday was only for final checks and submission.

**What I reviewed:** I found gaps in ChatGPT's plans, and ChatGPT fixed them. The main ones were:
- Codex needed the full assignment text in `docs/ASSIGNMENT.md`.
- Event routes needed to be protected.
- The Prisma 7 config filename needed checking.
- The Sunday-evening submission target was wrong.
- The Claude chat history was mandatory.
- The test report had to be on the task list.
- I also gave you the `AGENTS.md` rules.

**Last known state:**
- Your git remote `origin` already existed and the branch is `main`.
- `psql` was not found on PATH. The fix was to check `C:\Program Files\PostgreSQL`, add its `bin` folder to PATH, or install PostgreSQL 18, then create `ticket_booking_dev` and `ticket_booking_test`.
- You had not yet shared the Codex architecture output.

**Where this leaves you:** The 13 Dec deadline has passed. If you did not submit in time, contact Incubyte with a short, honest message about your exam travel and ask whether a late submission is possible. If you did submit, make sure `prompts/` includes this Claude chat.