# Status

## Current phase: 1 (Foundation), complete. Waiting for the go-ahead for Phase 2 (Long-Term).

### Phase 1: what was built
| Area | Where |
|---|---|
| Next.js 16.5 (App Router, TS strict), Tailwind 4, shadcn/ui (new-york), Prisma 7.10 + Postgres 16 | `package.json` (exact versions), `prisma/` |
| Docker: app + Postgres; migrate, seed and optional scheduler on start | `Dockerfile`, `docker-compose.yml`, `docker/` |
| Env-only config, `.env.example` (no secrets in the repo) | `.env.example`, `src/lib/env.ts` |
| Auth: login, logout, remember me, rate limit + lockout, forgot/reset password, invite acceptance | `src/server/auth.ts`, `src/app/(auth)/` |
| Mail: `log` (dev), `smtp`, `memory` (tests) drivers + `OutboundEmail` log | `src/lib/mail/` |
| Permissions: catalog, system roles, `authorize()`, property scope, fail-closed `scopedDb()` | `src/lib/permissions/` |
| Shared top bar (modules, property switcher, bell, account menu), launcher, module shells | `src/components/shell/`, `src/app/(staff)/` |
| Admin: Users (list, filters, invite/edit sheet, detail, disable/restore, resend invite, reset password), Roles & Permissions (list, create with templates, view, edit, clone, delete), Audit log | `src/app/(staff)/admin/`, `src/server/admin/` |
| Account: profile, security (password, devices), appearance (light/dark/system) | `src/app/(staff)/me/` |
| Scoped JSON API: `/api/properties`, `/api/properties/[id]` (GET/PATCH), `/api/units`; `/api/health`; `/api/cron/[job]` | `src/app/api/` |
| File storage interface: local disk / S3-compatible | `src/lib/storage/` |
| Seed: company "Rentals" (America/New_York), 4 PA/NJ properties with 3 long-term + 3 short-term units, 5 fake staff | `prisma/seed.ts` |

### How to run
- **Docker (everything):** `docker compose up --build` → http://localhost:3100. Sign in as `owner@example.com`, `admin@example.com`, `manager@example.com` (Maple Street Duplex only) or `staff@example.com`; password `rentals-demo-2026` (set `SEED_PASSWORD` to change). Mail is printed in the app log.
- **Local dev:** `cp .env.example .env` (fill the secrets), `docker compose up -d db`, `npm install`, `npx prisma migrate deploy`, `npm run db:seed`, `npm run dev` → http://localhost:3100.
- **Railway:** same Dockerfile; set `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`, `CRON_SECRET`, `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, `MAIL_DRIVER=smtp` + `SMTP_*`, `STORAGE_DRIVER=s3` + `S3_*`. Leave `RUN_SEED` unset in production. Point Railway cron (or any pinger) at `POST /api/cron/cleanup` with `Authorization: Bearer $CRON_SECRET`, or set `ENABLE_SCHEDULER=true`.

### Verification (2026-12-06)
- `npm run typecheck` and `npx eslint .`: clean.
- `npm test`: **64 passed** (23 unit, 41 integration against a separate `rentals_test` database).
  - `tests/integration/property-isolation.test.ts` (brief §8.3): a Manager restricted to Property A gets 404 for Property B **by URL** (page loader), **by API** (GET and PATCH route handlers), only A in **list endpoints** (data layer, `/api/properties`, `/api/units`), and NotFound from **data functions / server actions**; direct `scopedDb` writes to B fail; unscoped models are refused. A mutation check (scope rule weakened) makes 7 of these tests fail, so they do detect leaks.
  - `auth.test.ts`: login, uniform errors, rate limit, lockout, open-redirect guard, disabled users lose sessions, reset link single-use/expiry, invite → accept, cron secret.
  - `admin.test.ts`: role escalation rules, owner rules, property-grant limits, roles CRUD + audit rows.
- `npm run test:e2e` (Playwright): 6 passed on the dev server (desktop + phone), and 5 passed against the **Docker production build started from empty volumes** (migrations + seed ran on start).
- Reference folders were only read, never modified.

### Known gaps (planned)
- Notifications bell is a placeholder ("You're all caught up") until reminders exist (Phase 2).
- Property switcher lists every accessible property; filtering it by the current module's unit type comes with the Phase 2/3 list pages that use it.
- `/api/files/[id]` (access-checked downloads) arrives with the first uploads (Phase 2).
- Company settings and Exports pages: Phase 4 (launcher text already lists them).

### Still open (not blocking)
- Sample of the owner's Excel model when it exists (Phase 4, to check export columns).
- D-028 (one role per user) is a proposal: say if several roles per user are wanted.

### Next: Phase 2 (Long-Term)
Properties and units workspaces, leases, tenants + tenant portal (`/portal`, own session), invoices, manual payments with payment links, reminders by email, maintenance, inspections, expenses, reports, ported from OpenKOS.
