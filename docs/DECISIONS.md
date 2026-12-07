# Decisions log

Format: ID · date · decision · why. "Pending" items need the owner's answer.

## Phase 0 (2026-12-06)

**D-001 · Stack as briefed.** Next.js (latest stable, App Router), TypeScript strict, Tailwind 4, shadcn/ui (`new-york`, lucide), PostgreSQL + Prisma, Vitest, Playwright, Docker Compose, Railway. Versions pinned exactly at Phase 1 setup. Fonts self-hosted through `next/font` (no runtime Google calls).

**D-002 · Three separate session types.** Staff (`rp_staff`), tenant (`rp_tenant`, `/portal`), guest (`rp_guest`, `/stay`), each with its own account table, login screen and middleware. *Conflict with reference:* OpenKOS uses one `User` identity for staff and tenants (its ADR-011). The brief (§8.4) asks for route- and session-level separation, so the brief wins.

**D-003 · Auth built in-house.** Email + password, argon2id hashes, database sessions (hashed random token in an httpOnly, SameSite=Lax, Secure cookie), login rate limit per IP + per account in Postgres, password reset and invites via single-use hashed tokens. No external auth service. Mail through a `Mailer` interface with `log` (dev) and `smtp` drivers.

**D-004 · URL scheme.** `/` launcher; `/lt/**` Long-Term; `/st/**` Short-Term; `/admin/**`; `/me/**`; `/portal/**` tenants; `/stay/**` guests; `/api/**` machines. Full map in `docs/inventory/screens.md`. The guest site lives under `/stay` so the landlord launcher can own `/`; a separate guest domain can be pointed at `/stay` later with a host-based rewrite.

**D-005 · Whole-property leases become a unit flag.** OpenKOS lets a lease target either a unit or a whole property (nullable `unit_id`, hybrid rental modes). For U.S. single-family homes we model the house as one `Unit` with `isWholeProperty = true`. Same screens, simpler rules. Revisit only if the owner rents a duplex both whole and by unit.

**D-006 · Double-booking rule: DB constraint on our own holds; channel imports are flagged, not refused.** A Postgres `EXCLUDE USING gist` constraint (with `btree_gist`) forbids overlapping *exclusive* holds (all reservations, quote holds at checkout, owner/prep/maintenance blocks) per unit. Booking code also locks the unit row in a transaction. iCal-imported blocks are *external* holds: they close the dates for search, quotes and export, and new bookings that overlap them are refused under the lock, but they are kept outside the DB constraint. Otherwise, a booking made on Airbnb that collides with a direct booking (both made between syncs) could not be imported, and we would hide a real conflict instead of alerting about it. *Difference from reference:* Openfront relies on row locks only.

**D-007 · PENDING: look of the shared top bar.** Option A launcher-styled vs Option B module-native. See `design-system/rental-portal/pages/shell.md`. Each module keeps its own sidebar and page styling in both options.

**D-008 · Each module keeps its own components where they differ.** OpenKOS filled status badges vs Openfront dot badges; OpenKOS sheets for create/edit vs Openfront full-page forms; OpenKOS `DataTable` vs Openfront `ListSection`/`StatTiles`. Tokens are scoped by a module wrapper class (`.theme-lt`, `.theme-st`, `.stay-root`), so both sets of CSS variables coexist without leaking.

**D-009 · Launcher look from the screenshot.** Accent `#16a34a`, page `#f6f6f7`, card border `#e2e3e4`, square cards, 3px green bottom edge on hover, DM Serif Display + DM Sans (best match to the screenshot; Fraunces as fallback). Sub-page gray darkened from `#797a7d` to `#737477` for 4.5:1 contrast. Details in `design-system/rental-portal/pages/launcher.md`.

**D-010 · ui-ux-pro-max output used for rules, not looks.** Generator ran with `--design-system --persist -p rental-portal`. Its teal palette and Fira fonts conflict with the screenshot and the references (brief §3/§5 win). We keep its accessibility, touch, motion and responsive checklists. The `--stack` option does exist for `nextjs` (and `shadcn`); it applies to `--stack` searches, not to the design-system generator.

**D-011 · Launcher sub-pages that OpenKOS lacks.** "Invoices" = OpenKOS Collection Queue (`/dashboard/rent`) renamed; "Payments" = a new global payments list built from OpenKOS's DataTable, StatusBadge and PaymentDetailSheet; "Reports" = OpenKOS Financial Dashboard. For Short-Term, "Rates" = Openfront Pricing, "Messages" = Openfront Inbox, "Dashboard" = Openfront Today.

**D-012 · Email replaces WhatsApp.** Rent reminders, lease-expiry and guest messages go by email through a pluggable `NotificationDriver` (email now; SMS later). Same schedule (reminders 08:00, invoices 01:00) and dedup log as OpenKOS.

**D-013 · Scheduler.** One job runner: `/api/cron/[job]` protected by `CRON_SECRET` (Railway cron or any external pinger) plus an optional in-container interval timer started by the app container in Docker. Every job takes a Postgres advisory lock and is idempotent by unique keys. No Redis. Jobs: invoices (daily), recurring expenses (daily), reminders (daily), late fees (daily), lease expiry (daily), iCal import (every 15 min), quote/hold expiry (every 15 min), turnover tasks (on booking + daily sweep).

**D-014 · Calendar dates are Postgres `date`, half-open ranges.** Instants are `timestamptz` UTC and shown in the company time zone.

**D-015 · Online checkout replaced by manual payment for guests (Phases 1–4).** Openfront's checkout takes a card through Stripe. Ours ends with either "Reserved, pay by {method} within N hours" (instant-book listings) or "Request sent" (request listings), and staff record the payment. `PaymentGateway` interface reserved for Stripe later (brief §8.7).

**D-016 · Proposed drops (owner to confirm, see Q-3).** OpenKOS: unit types, utilities/meters, rental applications, public listing portal + SEO, plugins, 2FA/passkeys, CSV import, Indonesian locale. Openfront: collections/compare, reviews, payouts/owner statements, AI assistant, generic model admin, multi-host organizations. Everything else in the feature inventories is kept.

**D-017 · Reference-app conflicts recorded (brief §10).** (a) OpenKOS has no late fees; added as a new configurable rule. (b) OpenKOS has invoice statuses `cancelled`/`void` but no adjustment record type; we add `InvoiceAdjustment` and make money rows append-only (brief §8.5). (c) Openfront README claims no license; `LICENSE` (MIT) exists and governs. (d) Openfront syncs iCal only on page load; we add the 15-minute schedule. (e) Openfront has no DB overlap constraint; see D-006.
