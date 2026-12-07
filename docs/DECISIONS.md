# Decisions log

Format: ID · date · decision · why. "Pending" items need the owner's answer.

## Phase 0 (2026-12-06)

**D-001 · Stack as briefed.** Next.js (latest stable, App Router), TypeScript strict, Tailwind 4, shadcn/ui (`new-york`, lucide), PostgreSQL + Prisma, Vitest, Playwright, Docker Compose, Railway. Versions pinned exactly at Phase 1 setup. Fonts self-hosted through `next/font` (no runtime Google calls).

**D-002 · Three separate session types.** Staff (`rp_staff`), tenant (`rp_tenant`, `/portal`), guest (`rp_guest`, `/stay`), each with its own account table, login screen and middleware. *Conflict with reference:* OpenKOS uses one `User` identity for staff and tenants (its ADR-011). The brief (§8.4) asks for route- and session-level separation, so the brief wins.

**D-003 · Auth built in-house.** Email + password, argon2id hashes, database sessions (hashed random token in an httpOnly, SameSite=Lax, Secure cookie), login rate limit per IP + per account in Postgres, password reset and invites via single-use hashed tokens. No external auth service. Mail through a `Mailer` interface with `log` (dev) and `smtp` drivers.

**D-004 · URL scheme.** `/` launcher; `/lt/**` Long-Term; `/st/**` Short-Term; `/admin/**`; `/me/**`; `/portal/**` tenants; `/stay/**` guests; `/api/**` machines. Full map in `docs/inventory/screens.md`. The guest site lives under `/stay` so the landlord launcher can own `/`; a separate guest domain can be pointed at `/stay` later with a host-based rewrite.

**D-005 · Whole-property leases become a unit flag.** OpenKOS lets a lease target either a unit or a whole property (nullable `unit_id`, hybrid rental modes). For U.S. single-family homes we model the house as one `Unit` with `isWholeProperty = true`. Same screens, simpler rules. Revisit only if the owner rents a duplex both whole and by unit.

**D-006 · (Revised by D-018: no channel imports, so every hold is exclusive and covered by the constraint.)** Double-booking rule: DB constraint on our own holds; channel imports are flagged, not refused.** A Postgres `EXCLUDE USING gist` constraint (with `btree_gist`) forbids overlapping *exclusive* holds (all reservations, quote holds at checkout, owner/prep/maintenance blocks) per unit. Booking code also locks the unit row in a transaction. iCal-imported blocks are *external* holds: they close the dates for search, quotes and export, and new bookings that overlap them are refused under the lock, but they are kept outside the DB constraint. Otherwise, a booking made on Airbnb that collides with a direct booking (both made between syncs) could not be imported, and we would hide a real conflict instead of alerting about it. *Difference from reference:* Openfront relies on row locks only.

**D-007 · Top bar: Option A, neutral.** Owner chose one shared bar with the same look in every module. Restyled neutral per D-019 (zinc tokens, Geist, no green, no serif). Each module keeps its own sidebar and page styling. See `design-system/rental-portal/pages/shell.md`.

**D-008 · Each module keeps its own components where they differ.** OpenKOS filled status badges vs Openfront dot badges; OpenKOS sheets for create/edit vs Openfront full-page forms; OpenKOS `DataTable` vs Openfront `ListSection`/`StatTiles`. Tokens are scoped by a module wrapper class (`.theme-lt`, `.theme-st`, `.stay-root`), so both sets of CSS variables coexist without leaking.

**D-009 · (Superseded by D-019.)** Launcher look from the screenshot. Accent `#16a34a`, page `#f6f6f7`, card border `#e2e3e4`, square cards, 3px green bottom edge on hover, DM Serif Display + DM Sans (best match to the screenshot; Fraunces as fallback). Sub-page gray darkened from `#797a7d` to `#737477` for 4.5:1 contrast. Details in `design-system/rental-portal/pages/launcher.md`.

**D-010 · ui-ux-pro-max output used for rules, not looks.** Generator ran with `--design-system --persist -p rental-portal`. Its teal palette and Fira fonts conflict with the screenshot and the references (brief §3/§5 win). We keep its accessibility, touch, motion and responsive checklists. The `--stack` option does exist for `nextjs` (and `shadcn`); it applies to `--stack` searches, not to the design-system generator.

**D-011 · Launcher sub-pages that OpenKOS lacks.** "Invoices" = OpenKOS Collection Queue (`/dashboard/rent`) renamed; "Payments" = a new global payments list built from OpenKOS's DataTable, StatusBadge and PaymentDetailSheet; "Reports" = OpenKOS Financial Dashboard. For Short-Term, "Rates" = Openfront Pricing, "Messages" = Openfront Inbox, "Dashboard" = Openfront Today.

**D-012 · Email replaces WhatsApp.** Rent reminders, lease-expiry and guest messages go by email through a pluggable `NotificationDriver` (email now; SMS later). Same schedule (reminders 08:00, invoices 01:00) and dedup log as OpenKOS.

**D-013 · Scheduler.** One job runner: `/api/cron/[job]` protected by `CRON_SECRET` (Railway cron or any external pinger) plus an optional in-container interval timer started by the app container in Docker. Every job takes a Postgres advisory lock and is idempotent by unique keys. No Redis. Jobs: invoices (daily), recurring expenses (daily), reminders (daily), late fees (daily), lease expiry (daily), quote/hold expiry (every 15 min), turnover tasks (on booking + daily sweep), unpaid-stay reminders (daily). (iCal import removed by D-018.)

**D-014 · Calendar dates are Postgres `date`, half-open ranges.** Instants are `timestamptz` UTC and shown in the company time zone.

**D-015 · (Revised by D-020/D-022.)** Online checkout replaced by manual payment for guests. Openfront's checkout takes a card through Stripe. Ours ends with either "Reserved, pay by {method} within N hours" (instant-book listings) or "Request sent" (request listings), and staff record the payment. `PaymentGateway` interface reserved for Stripe later (brief §8.7).

**D-016 · Drops confirmed by the owner (2026-12-06), plus payouts/owner statements.** OpenKOS: unit types, utilities/meters, rental applications, public listing portal + SEO, plugins, 2FA/passkeys, CSV import, Indonesian locale. Openfront: collections/compare, reviews, payouts/owner statements, AI assistant, generic model admin, multi-host organizations. Everything else in the feature inventories is kept.

**D-017 · Reference-app conflicts recorded (brief §10).** (a) OpenKOS has no late fees; added as a new configurable rule. (b) OpenKOS has invoice statuses `cancelled`/`void` but no adjustment record type; we add `InvoiceAdjustment` and make money rows append-only (brief §8.5). (c) Openfront README claims no license; `LICENSE` (MIT) exists and governs. (d) Openfront syncs iCal only on page load; we add the 15-minute schedule. (e) Openfront has no DB overlap constraint; see D-006.

## Owner answers to Phase 0 questions (2026-12-06)

**D-018 · No Airbnb, Vrbo, Booking.com or any channel connection.** The owner doesn't use them. Removed: Channels page, iCal import and export, channel tables, 15-minute sync job, and "Channels" on the launcher. Brief §8.2 is out of scope. Kept so it can be added later without redesign: `CalendarBlock.source`, and `Reservation.source` (direct / operator for now). With no imports, every calendar hold is exclusive, so the DB constraint alone guarantees no double bookings (simplifies D-006).

**D-019 · Screenshot gives structure only.** From `launcher-reference.png` we take the simple block layout for the home screen and nothing else: no green accent, no serif fonts. Shell and launcher use the neutral zinc shadcn tokens and **Geist**. Supersedes D-009.

**D-020 · The app takes no payments; payment links instead.** No card processing, no gateway interface (brief §8.7 dropped; build it only if asked later). Staff paste a **payment link** (any URL: Stripe Payment Link, PayPal, Venmo, Zelle instructions page, etc.):
- a default link per lease and per listing, copied onto each new invoice or reservation and editable there;
- tenants (portal) and guests (trip page, confirmation email) see a **Pay** button that opens that link in a new tab;
- staff still **record each payment manually** (amount, date, method, reference). That keeps invoice and stay balances correct. Optionally a tenant can upload proof (OpenKOS flow), which staff confirm.

**D-021 · Name: "Rentals".** Used in the top bar, page titles, emails and the guest site. No mention of OpenKOS or Openfront anywhere in the UI. `NOTICE.md` stays in the repository only (license housekeeping for borrowed code; users never see it).

**D-022 · Guest bookings confirm instantly.** This is the usual direct-booking setup. Flow: quote → guest details → accept house rules and cancellation policy → **confirmed** at once, with a confirmation code, trip link, agreement to sign, and payment link + due date in the confirmation email. Default payment terms: full amount due within 48 hours of booking (editable per listing). Unpaid past the due date: the stay is flagged on the Short-Term dashboard and the guest gets one reminder. The system never auto-cancels; staff decide.

**D-023 · Time zone and location.** `Company.timeZone = America/New_York`. Properties in Pennsylvania and New Jersey (East Coast). Seed data uses PA/NJ addresses. Occupancy-tax and late-fee rules ship **off by default** and are configured per property. NJ and parts of PA (e.g. Philadelphia) have state/local occupancy taxes and landlord-law limits the owner should confirm.

**D-024 · Exports for Excel, not QuickBooks.** The owner doesn't use QuickBooks yet and plans an Excel model. Exports are clean, consistent **CSV (opens in Excel)** for invoices, payments, expenses and reservations, with the same columns everywhere: `Date, Type, Property, Unit, Tenant/Guest, Category, Amount, Tax, Memo, Reference`. Dates `MM/DD/YYYY`, amounts as plain numbers (no `$`) so formulas work. The Admin "account mapping" becomes a simple **category** list (one label per charge type, payment method and expense category) so every row lands in a predictable bucket. QuickBooks-specific layouts can be added later if needed. Optional `.xlsx` download: Phase 4, if wanted.

**D-025 · Also dropped:** payouts and owner statements (no third-party owners).

**D-026 · Guest site is neutral.** The guest site keeps Openfront's storefront structure and type (Fraunces headings, pill buttons, paper/ink layering) but in grays: all brand-hue chroma removed, accent near-black. Status colors keep their hues. The "accent theme" setting is not built. Values in `docs/design/openfront-tokens.md`.
