# BUILD BRIEF: Rental Portal (long-term + short-term)

You are building a new, standalone web app for a small U.S. landlord business (my dad's). It is unrelated to any other project of mine. Read this whole file before doing anything. Work in phases. At the end of each phase, stop, summarize, and wait for my go-ahead.

## 1. What we are building
One app, one login, one database, with two modules behind a home screen:
- **Long-Term Rentals**: functionality and UI/UX of OpenKOS (leases, tenants, invoices, rent, maintenance, tenant portal).
- **Short-Term Rentals**: functionality and UI/UX of Openfront Rental (nightly stays, rates, calendar, direct booking, guest side), plus Airbnb/Vrbo calendar sync that Openfront lacks.

Scale: about 3 long-term and 3 short-term units now, built so adding many more properties later needs no redesign. U.S. only: USD, English, U.S. date and phone formats.

## 2. Reference code (read-only, never edit)
- `../OpenKos` (Laravel + React/Inertia, Apache-2.0): the long-term reference. Start with `README.md`, `docs/architecture.md`, `docs/business-workflows.md`, `docs/multi-tenant-occupancy.md`, `docs/payment-reconciliation.md`, `database/migrations`, `app/Policies`, `resources/js/pages`, `resources/js/components`.
- `../openfront-rental` (Next.js 16 + Keystone + Prisma, MIT): the short-term reference. Start with `README.md`, `schema.prisma`, `features/keystone/models`, `features/keystone/mutations/createStayReservation.ts`, `features/keystone/utils/stayPricing.ts`, `features/integrations/channels`, `features/dashboard`, `features/storefront`, `app/`.
- `./launcher-reference.png`: the look of the home screen (see section 5).

Do not copy these projects' code verbatim. Re-implement their behavior and visuals in the stack below. Keep a `NOTICE.md` crediting both projects and their licenses. Do not reuse their names, logos, or the demo data. Before copying any literal text or code from openfront-rental, re-check its LICENSE file (its README claims there is no license but a LICENSE file with MIT exists).

## 3. Non-negotiable: UI/UX parity
The people using this already like how those two apps look and work. **Do not redesign them.**
- Inside each module, match the reference app's layout, navigation, page structure, spacing, component choices, empty states, forms, tables, status badges, and flows, screen by screen.
- Phase 0 must extract each reference app's design tokens (colors, fonts, radii, shadows, spacing, dark/light mode) into `docs/design/openkos-tokens.md` and `docs/design/openfront-tokens.md`, and take a screen inventory (every page, what is on it, how you reach it).
- Both modules share one shell (header, user menu, property switcher), but each module keeps its own visual identity from its reference unless I say otherwise. If the two clash badly side by side, show me both options and let me choose; do not decide silently.
- OpenKOS is React and Tailwind. Port components almost directly. Openfront is Next.js, Tailwind 4 and shadcn/ui. Both map cleanly to our stack.
- Remove only what does not apply to the U.S.: WhatsApp reminders, Indonesian language and currency, regional install questions. Replace WhatsApp reminders with email (and keep the pluggable notification driver idea).

## 4. Use the ui-ux-pro-max skill, with limits
Install: `/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill` then `/plugin install ui-ux-pro-max@ui-ux-pro-max-skill` (or `npx ui-ux-pro-max-cli init --ai claude`). It triggers automatically when you do UI/UX work. Python 3 is required for its design-system script.
- Use it for: the home launcher, the shared shell, accessibility and responsive checks, and any NEW screen that has no reference (settings, roles, exports, property switcher).
- Run its design-system generator with `--persist` so the output lands in `design-system/<project>/MASTER.md`, and try `--stack nextjs` (verify the stack name exists; fall back to shadcn/react if not).
- Do NOT let it restyle screens ported from OpenKOS or Openfront. Where its advice conflicts with section 3, section 3 wins. Use its checklist only for accessibility, contrast, touch targets and responsiveness fixes that keep the look intact.

## 5. Home screen
After login the user lands on a launcher like `./launcher-reference.png`: greeting ("Good morning/afternoon/evening, {first name}"), subtitle "Where are you working today?", and a grid of large cards. Each card has an icon tile, a serif display heading, a one-line description, and a small muted list of sub-pages. Card has a thin accent border on hover. Light gray page background, white cards.
Cards for now:
1. **Long-Term Rentals**: "Properties, leases, tenants, rent and maintenance." Sub-pages: Dashboard, Properties, Leases, Tenants, Invoices, Payments, Maintenance, Reports.
2. **Short-Term Rentals**: "Stays, calendar, rates and guests." Sub-pages: Calendar, Reservations, Properties, Rates, Guests, Messages, Channels, Reports.
3. A third card for **Admin**: users and roles, company settings, exports, audit log.
Cards a user has no permission for are hidden. Match the fonts and colors in the screenshot as closely as you can read them.

## 6. Stack
- Next.js (latest stable, App Router), TypeScript strict, Tailwind, shadcn/ui.
- PostgreSQL with Prisma. Money as integer cents. All dates stored UTC, displayed in the company's time zone.
- Auth: email and password with sessions. No external service needed locally; password reset and invites must work with a dev "log" mail driver and with SMTP when configured. Do not require a verification email to create an account; accounts are created by invitation from an admin.
- File uploads (lease documents, payment proofs, maintenance photos): a storage interface with local disk for dev and S3-compatible for production.
- Background work (rent invoice generation, reminders, calendar sync): one scheduled-job runner started by the app container or a cron-hit endpoint protected by a secret. Keep it simple; no Redis unless truly needed.
- Docker: `docker-compose.yml` with app + Postgres so `docker compose up` gives a working app with seed data. Must also deploy to Railway with just env vars.
- Tests: Vitest for logic (pricing, overlaps, invoice generation, permissions), Playwright for the main flows.

## 7. Data model (outline; refine in Phase 0)
- **Company** (single company now; keep the id on records so multi-company is possible later).
- **User**, **Membership** (user + role), **Role** with permissions, **PropertyAccess** (which properties a user may see; empty = all if the role allows).
- **Property**, **Unit** (type: long_term | short_term), address, photos, amenities.
- Long-term: **Tenant**, **Lease** (dates, rent amount, billing interval, deposit, status), **Occupant**, **Invoice**, **Payment** (manual entry, proof upload, confirm), **LateFee** rule, **MaintenanceTicket**, **Document**, **Expense**, **RecurringExpense**, **Inspection** (as OpenKOS).
- Short-term: **Listing**, **RatePlan**, **SeasonalRate**, **Fee**, **TaxRule**, **CancellationPolicy**, **Guest**, **Reservation** (+ line items, amendments), **CalendarBlock**, **ChannelConnection** (iCal URLs), **Quote**, **StayAgreement**, **SecurityDeposit**, **PropertyTask** (cleaning/turnover), **Message**.
- Shared: **Notification**, **AuditLog**, **ExportJob**.

## 8. Rules that must hold
1. **No double bookings.** Enforce overlap prevention in the database, not only in code: a Postgres exclusion constraint on (unit, date range) using `btree_gist`, written as a raw SQL migration, plus a transaction in the booking code. Write a test that tries to double-book concurrently.
2. **Calendar sync (Airbnb, Vrbo, Booking.com via iCal).** Import each connected feed on a schedule (every 15 minutes), turn events into calendar blocks, handle cancellations and removed events, and avoid echo loops. Export one tokenized iCal feed per unit that other platforms can subscribe to. Show last-sync time and errors per channel. Be honest in the UI that iCal carries dates only, not rates or guest details, and that platforms refresh on their own schedule.
3. **Permissions.** Roles: Owner, Admin, Manager, Staff (read-mostly), plus tenant and guest as separate portal identities. Every query and server action checks both role permission and property access. Write tests proving a user restricted to Property A cannot read or change Property B by URL, by API, or by list endpoint.
4. **Tenant portal** (long-term): sign in, see lease, invoices, payment history, submit payment proof, open maintenance requests, download documents. **Guest side** (short-term): search or open a listing, get a quote, reserve, see trip details and agreement, message the host. Keep these separate from the landlord side at the route and session level.
5. **Money correctness.** Invoices and payments are append-only with void and adjustment records, never silent edits. Rent generation is idempotent (running twice never double-bills). Totals reconcile; add tests.
6. **Exports.** Provide CSV exports of invoices, payments, expenses and reservations with columns suited to import into QuickBooks (date, customer/guest, property/unit, account category, amount, tax, memo, reference). Make the account mapping configurable in Admin. A QuickBooks-ready format is a priority over live online payments.
7. **Online payments** are low priority. Build the payment interface so a Stripe gateway can be added later, but ship Phase 1 to 4 with manual payments only.
8. Security basics: hashed passwords, rate-limited login, CSRF-safe actions, input validation (zod) on every server action, private file access checks, audit log of sensitive actions, no secrets in the repo, `.env.example` provided.

## 9. Phases (stop after each)
**Phase 0, Inventory (no app code).** Read both references. Produce in `docs/`: feature inventory for each (what it does, what we keep, what we drop and why), screen inventory with routes, design tokens files, data model proposal, and a short risks list. Install the ui-ux-pro-max skill and generate the persisted design system for the shell. Ask me any questions that block Phase 1. Stop.
**Phase 1, Foundation.** Repo setup, Docker, Prisma, auth, invitations, roles, property access, shell, launcher home, Admin pages for users and roles, seed data (3 long-term and 3 short-term units, fake people). Tests for permissions. Stop.
**Phase 2, Long-term module.** Port screens and flows from OpenKOS in this order: properties and units, tenants, leases, invoice generation, payments, maintenance, documents, expenses, dashboard and reports, tenant portal. Stop after each of: leases+invoices, payments, tenant portal.
**Phase 3, Short-term module.** Listings and rates, calendar with the DB-level overlap rule, quotes and reservations, guest side, agreements, cleaning tasks, iCal import/export with the scheduler, dashboard and reports. Stop after: calendar+overlap, iCal sync, guest side.
**Phase 4, Money and exports.** QuickBooks-style CSV exports with mapping, owner/property reports, audit log views.
**Phase 5, Hardening and deploy.** Security review, backups notes, Railway deploy guide, README for non-developers, Playwright end-to-end flows.

## 10. How to work
- Plan first, then build in small slices. Commit after each slice with a clear message.
- Compare each finished screen to its reference screenshot or running reference app and list differences. The reference apps can be run with `docker compose up` from the parent folder (RentTools and Openfront are there; OpenKOS needs PHP 8.4, Composer, Node 22 and Postgres 16, so prefer reading its code and tests over running it).
- Never delete or rewrite files in the reference folders.
- If a requirement here conflicts with what the reference actually does, tell me and propose a choice; do not guess.
- Keep a running `docs/DECISIONS.md` and `docs/STATUS.md`.
- Start now with Phase 0 only.
