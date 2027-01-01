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

## Phase 1 (2026-12-06)

**D-027 · Cache Components off.** Next.js 16.5 scaffolds with `cacheComponents: true`. Every landlord, tenant and guest page is per-request and permission-checked, so we turn it off and use plain dynamic rendering (no reliance on implicit caching, risk R-10). Can be revisited for the public guest pages in Phase 3.

**D-028 · One role per user (proposal; tell us if you want several).** OpenKOS lets a user hold several roles (checkboxes). Our data model gives each user one role per company (`Membership.roleId`), and the Invite/Edit sheet shows the roles as a single-choice list in the same place and style. Simpler to reason about for a small team; custom roles cover combinations.

**D-029 · Role and access rules.**
- System roles (Owner, Admin, Manager, Staff) have fixed permissions. Clone one to customize. (OpenKOS: "System roles have all permissions"; ours Manager/Staff are partial, so the message says "fixed".)
- No privilege escalation: only an Owner can make someone an Owner; nobody can grant, assign or remove permissions they don't hold; nobody can edit a user who has more access; you can't change your own role or disable yourself; the company always keeps one active Owner.
- Property access: a role with `properties.all` sees every property (including new ones); otherwise the user sees only the properties assigned to them, and none if none are assigned. An editor can only assign properties they can see; access to properties they can't see is left untouched.
- Records outside a user's properties answer **404**, never 403, so their existence doesn't leak.

**D-030 · Two small behavior changes from OpenKOS.** (a) Deleting a role that users still have is blocked with "Move this role's N users to another role first" (OpenKOS strips the role; with one role per user that would leave them with none). (b) Disabled users get a **Restore Access** action (OpenKOS used an Active toggle in the form).

**D-031 · Module chrome under the shared bar.** Module sidebars keep their reference look but show the module name instead of a logo, and have no user footer (account menu, appearance and sign-out live in the shared top bar). A module appears in the launcher and top bar only if the user can open at least one of its pages (e.g. Manager holds `exports.run`, but Admin stays hidden until the Exports page exists).

**D-032 · Phase 1 placeholders.** `/lt` (unit metrics), `/lt/properties` + `/lt/properties/[id]` (scoped list/detail) and `/st` (Openfront "Today" tiles) exist to prove the shell and property scoping. They are replaced by the full ported screens in Phases 2 and 3.

**D-033 · Security settings.** Passwords: argon2id (19 MiB, t=2), at least 10 characters. Login: 30 attempts / 15 min per IP, 10 / 15 min per email, account lock 15 min after 10 wrong passwords, same error for unknown email and wrong password. Sessions: random 256-bit token in an httpOnly, SameSite=Lax cookie (`Secure` in production), only an HMAC of it stored; 12 hours, or 30 days with "Remember me". Reset links: 60 minutes, single use, sign out all devices. Invites: 7 days, single use. Mutating JSON API routes require same-origin `Origin` + `application/json` (server actions use Next's built-in origin check). Every sensitive action writes an audit row.

**D-034 · Invitation model.** Inviting creates the user (status `invited`), their membership, role and property access right away; the `Invitation` row only holds the token. So invited people show in the Users list with "Invite pending" (as in OpenKOS) and their access can be edited before they accept.

## Phase 2, slice 1: leases and invoices (2026-12-07)

**D-035 · Money and lease rules enforced by the database, not only the app.**
- One active lease per unit (partial unique index). Extra people join that lease as co-tenants (OpenKOS behavior); a tenant can be on only one active lease.
- Invoice lines and adjustments can never be edited or deleted; invoices can never be deleted; an invoice's number, lease, period and dates can't change; a void invoice can't be reopened (triggers).
- An invoice's stored total must equal its lines plus adjustments when each transaction commits (deferred constraint trigger). A follow-up migration (`20261207030000_fix_invoice_total_check`) fixed a bug in the first version of this trigger that the new tests caught; no data was affected.
- Rent generation is idempotent: one rent invoice per (lease, period start), a per-lease lock, and voided periods are never re-billed.

**D-036 · Rent schedule.** Periods follow calendar months (or weeks/years; every 1–12). A lease that starts or ends mid-month is **prorated by default** (rent × days lived ÷ days in the period), with a per-lease switch. With the switch off we keep OpenKOS's rule (a start after the due day begins billing next month). Weekly leases step by whole weeks (OpenKOS's weekly math drifted). OpenKOS's "daily" interval is dropped (no daily long-term rent in PA/NJ use). Arrears billing follows OpenKOS (due one period later).

**D-037 · Lease lifecycle.**
- End date is optional: no end date = month-to-month. *(Superseded by D-080: the end date is now required, with a "continues month-to-month" setting.)* A daily job marks fixed-term leases past their end date **Expired** (OpenKOS never set it); the unit stays occupied until staff record the move-out.
- **Renew** needs an end date; the new lease starts the day after the old one ends, for N months/years, at the new rent; an overdue balance must be confirmed ("I understand, renew anyway").
- **Move out** ends the lease on the move-out date (status Terminated), voids unpaid invoices for periods after that date, and frees the unit. No automatic refund of the current period; staff add a credit if they want to.
- **Move to another unit**: the tenants join the target's lease, or a new lease starts there the day after the move-out or after the last period already billed, whichever is later, so no day is billed twice. The deposit moves with them.
- **Deposit settlement** (after move-out): itemized deductions (capped at the deposit), refund = deposit − deductions, saved as a draft or marked settled (final). PA and NJ require an itemized list within 30 days; the sheet says so.

**D-038 · Deposit on renewal is always carried forward.** OpenKOS's renew sheet asks how to handle the deposit (carry forward / refund and collect new / forfeit), but its own code ignores the answer and always copies the deposit. We drop the question and carry it forward; the deposit is settled once, at the final move-out. *Proposal: tell us if you want the other options to really work.*

**D-039 · Invoices.** Numbers `INV-2026-0001`, leases `LSE-2026-0001` (per-company counters, prefixes in company settings). Rent invoices are created up to the end of the month two months ahead (OpenKOS horizon), right after a lease is created, renewed or moved, and by the daily job. Stored status is Pending / Partial / Paid / Void; **Overdue** and **Upcoming** are shown from the dates. Changes are adjustments: a charge (e.g. late fee) or a credit (e.g. discount), never below what's been paid. Void only before any payment, with a reason. One-off invoices (repairs, utilities, fees) can be created on a lease. Each invoice carries the lease's pasted payment link (D-020); changing the link on the lease updates unpaid invoices that still show the old one.
  - *Amended 2026-12-08 (owner question):* because rent is billed ahead, staff totals no longer say "Outstanding" for every unpaid invoice. The lease page, lease list and invoice pages show **Due now** (due today or earlier, overdue included); the lease page adds **Next payment** (amount and due date of the first unpaid bill not yet due). Bills created ahead are not owed and are not totalled anywhere, on either side. The tenant portal shows what is due now, or else the next payment with its date, with Pay Online (the payment link) and I Made a Payment, so a tenant can pay early; staff then record or confirm the payment by hand (no automatic payment detection).

**D-040 · Tenants and units, U.S. version.** Tenants have first/last name, phone (stored as (555) 555-5555), email, date of birth, emergency contact; no ID-card fields. Unit occupancy follows leases: "Occupied" can't be picked by hand and a leased unit can only be switched to Maintenance. A whole-property unit can't be leased while another unit in the property is, and the reverse. Units under Maintenance or Unavailable can't be leased. Units, tenants and properties are archived (restorable), never deleted, and can't be archived while on an active lease. Asking rent per unit has a dated history and pre-fills new leases; a lease keeps its own rent.

**D-041 · Collection queue.** `/lt/invoices` opens on what still needs collecting (Overdue, Pending, Partial). OpenKOS's tabs (Due today, Pending review, ...) map to the status filter; "Pending review" arrives with payments.

## Phase 2, slice 2: payments and reminders (2026-12-07)

**D-042 · A payment belongs to a lease and is split across its invoices.** OpenKOS records a payment against one invoice. Ours can cover several: it pays the chosen invoice first (when recorded from an invoice), then the oldest open invoices. The sheet shows the split live before saving. A payment can't be more than the lease owes (open invoices, including the upcoming ones already billed), so there is no running tenant credit balance; extra money waits until it can be applied.

**D-043 · Money rules enforced by the database (as D-035).**
- Payments and allocations are never deleted, and a payment's amount, date, method and lease never change.
- Status only moves Awaiting review → Received or Rejected, and Received → Void.
- At commit, a payment must be fully allocated, every invoice's paid amount must equal its received payments, and nothing can be overpaid.
- An allocation must point at an invoice of the same lease.
- Two payments saved at the same moment can't both fill the same balance (invoice row locks; tested).

**D-044 · U.S. payment methods; staff entries count at once.**
- Methods: check (with check number), cash, bank transfer (ACH), Zelle, Venmo, money order, card, other. OpenKOS's e-wallet and gateway options are dropped (no online processing, D-020).
- A payment staff record is Received immediately.
- A payment a tenant reports (portal, slice 3) waits as Awaiting review until staff Confirm or Reject it. Confirming is refused if the invoice was meanwhile paid another way.
- Proof uploads arrive with the portal and file downloads (slice 3).

**D-045 · Mistakes and bounced checks are voided, never edited.** Void (with a reason) reverses a received payment and reopens its invoices; record the right payment again. An invoice with received payments can't be voided (void the payments first) or credited below what's paid.

**D-046 · Receipts.** Each payment gets a number (`RCT-2026-0001`, prefix in company settings). The payment page prints as a receipt: company, tenant, unit address, date, method, invoices paid and what's still owed on each.

**D-047 · Rent reminders by email (replaces OpenKOS's WhatsApp).**
- Sent to the lease's primary tenant: 3 days before the due date, on the due date, and 1, 3 and 7 days after if still unpaid (OpenKOS defaults; all editable).
- Sent from 8 a.m. company time. Each reminder goes out once (a logged unique key), however often the job runs.
- Staff can also press Send Reminder on an invoice, at most once a day per invoice.
- The invoice page lists every reminder sent and whether it was delivered.
- **Off until the owner turns it on** (Payments → Reminders), so no tenant gets email from the demo or by surprise.
- Proposals: co-tenants aren't emailed (only the primary tenant, as in OpenKOS); say if they should be.
- The settings live on the Payments page until the Company settings page exists (Phase 4).

**D-048 · Payments page.** OpenKOS shows payments only on invoices. `/lt/payments` is a company-wide ledger (filters: status, method, property; search by receipt, tenant, check number or invoice) with "Collected this month" and "Awaiting review" totals. Each lease also has a Payments tab.

**D-049 · Automatic late fees are not in this slice.** Late fees can be added by hand today (Adjust → Charge, or a one-off invoice with a Late fee line). An automatic rule (grace days, flat or percent, once) needs the owner's numbers, and NJ limits late fees for some senior tenants, so it waits for the owner's answer (see STATUS).

## Phase 2: maintenance (2026-12-08)

**D-050 · Maintenance tickets (OpenKOS flow).**
- A ticket has a property, a unit or "common area", a title, description, priority (low, medium, high, urgent) and a number (`MNT-2026-0001`). It links to the unit's active lease when there is one.
- Status: Reported → In progress → Resolved, or Cancelled from either open state (same rules as OpenKOS).
- Assign: anyone with Update can take a ticket; assigning someone else needs Assign. Only active staff who work on that property can be chosen.
- Delete removes the ticket from lists. The row and the audit log keep the record.
- The list opens on open tickets. Totals: open, urgent or high, in progress, resolved this month.

**D-051 · Blocking a unit doesn't move the tenant.** OpenKOS's "Block unit" can also move the tenants to another unit and move them back later. We already have Move to Another Unit on the lease (D-037), so blocking only marks the unit Maintenance. The lease and rent carry on. When the last blocking ticket on the unit is resolved, cancelled or deleted, the unit goes back to Occupied or Available. "Keep under Maintenance" overrides that.

**D-052 · Repair cost on a ticket is a note.** The cost recorded on a ticket is for reference. Money spent is recorded under Expenses (next). Photos on tickets come with file uploads (documents step).

## Phase 2: documents and file uploads (2026-12-08)

**D-053 · Documents attach to a tenant, lease, property or maintenance ticket.**
- OpenKOS has tenant documents only; its lease and property Documents tabs say "coming soon". Ours work on all four, plus photos on tickets.
- A property's tab also lists the documents of its leases and tickets. A tenant's tab also lists their leases' documents.
- Types: lease agreement, addendum, ID document, insurance, notice, inspection, receipt, photo, other.
- **Who can do what follows the owner record** (OpenKOS): you can see a lease's documents if you can view leases and that property, and upload or delete them if you can edit leases. No separate document permissions.

**D-054 · File safety.**
- PDF, JPG, PNG and Word only, up to 10 MB (OpenKOS limits). The type is decided from the file's content, not its name or the browser's claim.
- Files are stored under random names in private storage (local disk in dev, S3-compatible in production).
- They are served only through `/api/files/[id]`, which checks that you can see a live document holding the file. Otherwise it answers 404 (401 when signed out).
- PDFs and images open in the browser inside a sandbox; Word files download.
- Deleting a document removes the file's bytes. The record and audit entry stay, so who uploaded and deleted what is still known.
- **Share with tenant:** only tenant and lease documents can be shared. The tenant portal (coming) shows only shared documents.

## Phase 2: expenses (2026-12-08)

**D-055 · Expense categories follow IRS Schedule E.**
- OpenKOS ships 8 generic categories (maintenance, utilities, repairs and so on).
- Ours are preset per company to the Schedule E (Form 1040) expense lines: Advertising (5) … Utilities (17), plus Other (19). Each category stores its line, so year-end totals map straight onto a U.S. landlord's return.
- Categories can be added, renamed or turned off, never deleted (old expenses keep theirs). Managing them needs Edit expenses.

**D-056 · Expenses are money rows: what was spent, when and where never changes.**
- OpenKOS lets staff edit an expense's amount and date.
- Ours follow the brief's append-only rule. Once recorded, the amount, date and property are fixed (a DB trigger also refuses changes and deletes). To fix one, void it with a reason and record it again. Category, unit, vendor, notes and receipts can still be edited.
- Voided expenses stay listed (struck through) and are left out of every total.
- An expense date can't be in the future; planned costs belong in recurring bills.
- Receipts are documents owned by the expense (D-053, D-054). They appear on the property's Documents tab and use the same access-checked downloads.

**D-057 · Recurring bills.**
- Every N weeks, months or years, with an optional last date. Dates are counted from the first date, so a bill on the 31st lands on Feb 28 and is back on Mar 31 (OpenKOS does the same).
- The `expenses` job runs hourly and records each due date once, using each company's own date. A unique key on (bill, date) makes repeats harmless, and a row lock keeps two runners apart. One run catches up at most 120 dates.
- Adding a bill whose first date is today or earlier records those dates right away.
- Editing a bill changes only dates not yet recorded.
- **Pause and resume:** pause stops new dates. Resume skips the dates missed while paused, so pausing over the winter doesn't record winter lawn care on resume. OpenKOS resumes from the stored next date, which would record them.
- End stops the bill for good; the expenses it already recorded stay.

## Phase 2: dashboard and reports (2026-12-08)

**D-058 · One overview dashboard plus an Income and Expenses report.**
- OpenKOS has three dashboards: overview, rent and financial. Its rent dashboard is an invoice queue, which our Invoices list already covers with Overdue, Pending and Partial filters.
- `/lt` is the overview: occupancy, money collected this month, overdue rent, expenses this month (with net), a Needs Attention list (overdue invoices, invoices due today, payments to review, open tickets, leases ending within 60 days) and recent activity from the audit log.
- `/lt/reports` is the financial view.
- Each block shows only if the user may see that module. Every number goes through the property scope, and so does the activity feed.
- Roles without the dashboard (e.g. Maintenance Tech) are sent to their first section instead of a "no access" page.

**D-059 · Reports are cash basis, with Schedule E totals and a CSV.**
- Income is money received (confirmed payments by date received). Expenses are recorded and not voided, by date spent. This is how most small U.S. landlords file.
- Rent billed in the period is shown alongside for comparison.
- Periods: this month, this quarter, this year, last year, or custom dates. Filters: one property or all.
- Breakdowns by property, by Schedule E line (D-055) and by month.
- **Download CSV** produces an Excel-friendly file (UTF-8 with BOM, MM/DD/YYYY, plain amounts, as in data-model §6) at `/api/reports/income-expenses`, signed-in and scoped like the page.
- The full export module (ExportJob, per-dataset files) is still to come.

## Phase 2: tenant portal (2026-12-08)

**D-060 · The tenant portal is a separate sign-in that reuses the staff services.**
- Tenants have their own tables (`TenantAccount`, `TenantSession`, `TenantToken`) and their own cookie, `rp_tenant`, sent only under `/portal`. A staff session never opens the portal and a tenant session never opens staff pages or `/api/files`; tests check both ways.
- Staff invite a tenant from the tenant page (Send Portal Invite, Resend, Turn Off Access; needs `tenants.invite`). The invite goes to the email on the tenant record and works once, for 7 days. Turning access off signs the tenant out everywhere.
- Sign-in has its own limits: 30 tries per address and 10 per email in 15 minutes, and an account locks for 15 minutes after 10 wrong passwords. Forgot-password links work once, for 60 minutes, and the answer is the same whether or not the email has an account.
- **What tenants can do:** see their balance, invoices, payments and lease; tell the landlord about a payment made outside the app (Zelle, check and so on) with optional proof; request a repair with up to 5 photos; download documents staff shared with them and files they sent.
- **Acting context:** a reported payment or repair request is created by the same `recordPayment` and `createTicket` code staff use, called with a narrow context for that one property and just the needed permission, and no staff user. So the money rules (allocation, append-only rows, database guards) are the same, and the audit log shows no staff actor. Reported payments stay **pending** until staff confirm them (D-043), and a tenant may have at most 5 pending. Urgent requests get priority "urgent"; others "medium".
- Tenants never see staff-only fields: ticket cost, assignee and internal notes, unshared documents, other households' data. Every portal query starts from the signed-in tenant's own leases.
- The home page shows what is due now (or the next payment when nothing is due yet), any reported payment still waiting for review, open repair requests and the number of documents.
- **Not built (proposals for the owner):** online card/ACH payments inside the portal (today: the company's pay link, if set, plus "I Made a Payment"); notifying staff by email when a tenant reports a payment or opens a request (they show up in the Payments review filter and the open tickets list, and on the dashboard's Needs Attention).
- Browser tests run one at a time (`workers: 1`) because they share and change one seeded dev database, and each run starts with fresh sign-in counters.

## Phase 3: short-term, slice 1: listings, rates, calendar (2026-12-08)

**D-061 · One current listing per short-term unit; prices come from the default rate plan, else the listing.**
- A listing sells one short-term unit. A unit has at most one listing that is not archived (unique index `listing_one_per_unit`). To start over, archive the listing; it stays as history and can't be edited or booked.
- Listings start as drafts. Publishing needs a nightly rate; other gaps (description, cancellation policy, payment link, house rules, capacity) show as readiness checks, and publishing with gaps asks first.
- **Price used for a stay:** the default active rate plan; else the first active plan; else the listing's own nightly rate. A plan's minimum and maximum stay and cancellation policy, when set, replace the listing's.
- Seasons give a date window either a fixed nightly price or a percentage up or down; where windows overlap, the higher priority wins. Weekly discount from 7 nights, monthly from 28 (never both). Fees: only the ones charged on every stay; pet fees only when pets come. Taxes apply to the nightly total plus taxable fees; taxes marked "included in prices" are shown but not added. Taxes are off until the owner adds them (D-023).
- The app doesn't take payments: each listing has a payment link and a "pay within" time.
- Short-term units can only be created by the seed for now; the property and unit forms make long-term units. A short-term properties page comes with a later slice.
- Database checks back the forms: lower-case slug, one default plan per listing, discounts up to 90%, a season has exactly one of price or percentage, tax rates up to 50%.

**D-062 · No double bookings: a database rule plus a row lock.**
- Every held night is a `CalendarBlock` (reservation, quote hold, owner hold, preparation or maintenance) with dates as [first night, check-out), so back-to-back stays are allowed.
- Postgres refuses two active blocks on one unit whose dates overlap: exclusion constraint `calendar_block_no_overlap` (`btree_gist`, `daterange(startDate, endDate, '[)')`, only where status is active). This holds whatever the app code does.
- The app also locks the unit row (`SELECT … FOR UPDATE`) inside the transaction before checking, so the guest gets a clear message naming the overlapping dates. If the database refuses anyway (error 23P01), the guest sees "Those nights were just taken."
- Tested: 20 simultaneous requests for the same nights give exactly one success, both through the app and with the lock skipped.
- Released blocks stay as history (status released, who and when). Reservation and quote holds can only be freed by changing the reservation, not from the calendar.

## Phase 3: short-term, slice 2: reservations and the guest site (2026-12-08)

**D-063 · Guests book without an account; private links stand in for a sign-in.**
- The guest site is `/stay`: published listings, a listing page with an availability calendar, checkout, and a trip page. It reads no staff or tenant session.
- **Quote first, then book.** Picking dates creates a quote that fixes the price for 30 minutes and holds no nights. Booking turns the quote into a reservation under the unit lock and the no-overlap rule (D-062), so two guests can't book the same nights; the loser is told the nights were just booked. Tested: 12 simultaneous checkouts give one booking.
- Quote links carry a random 256-bit token; only its hash is stored. A second click on Book within 15 minutes, with the same email, returns the same trip instead of an error.
- **Trip link:** `/stay/trips/<token>`, where the token is an HMAC of the reservation id with the server secret; only its hash is stored. The guest gets it by email and can have it resent from "Find my trip" (confirmation code plus email; the answer is the same whether or not they match). Pages with tokens send no referrer and ask not to be indexed. The street address shows only once the stay is confirmed.
- Instant-book listings confirm at once; request-to-book listings wait as "Request" (shown lighter on the calendar, nights held) until staff accept or decline (D-022). The guest is emailed on booking, accept, decline, cancel (if staff choose) and host replies.
- Rate limits per IP: 60 quotes and 10 bookings per 15 minutes; Find my trip 10 per IP and 5 per email; 20 guest messages per stay per hour.

**D-064 · A reservation's money is fixed when booked and checked by the database.**
- Each stay stores its lines: one per night at list price, a negative discount line, fees, and taxes not included in prices. A deferred database check makes the lines add up to the total; lines can't be edited or deleted. Dates, guest counts, amounts and the price snapshot can't change after booking, and a reservation can't be deleted.
- Statuses: Request → Confirmed → Checked in → Completed; or Declined, Cancelled, No-show. Closed stays don't reopen. Decline, cancel and no-show open the nights again. Two staff clicking at once can't both apply a change.
- **Payments:** the app takes none (D-020). The guest pays with the listing's payment link; staff record what arrives (number from the receipt counter) and can void a mistake. Paid can't exceed the total, and the paid state (unpaid, part paid, paid) must match the amount. One reminder is emailed if the payment is overdue (scheduled job "stays", which also expires old quotes).
- Staff can also book by phone/email ("New reservation"): same pricing and checks, confirmed at once, optional confirmation email.
- Messages: one conversation per stay; guests write from the trip page, staff from the reservation or Messages. Messages can't be edited.
- Guests are matched by email, so a returning guest keeps one profile. Staff see guests and conversations only for properties they can access.

**Not built yet (deferred):** changing dates or guests on a booking, refunds (record outside the app), collecting the security deposit, listing photos, online card payments, and emailing staff about new bookings, requests and guest messages (they show on the Reservations "Needs attention" view and as unread Messages). The last two are owner questions, added to the D-060 list.

## Phase 3: short-term, slice 3: agreements, deposits, cleaning tasks (2026-12-08)

**D-065 · Each confirmed stay gets a rental agreement the guest signs by typing their name.**
- Made when a stay becomes confirmed (instant booking, staff booking, or accepting a request), not for requests, so a pending request never shows the address.
- The text is built once and frozen: the company's agreement wording, the stay's facts (guest, address, dates and times, guests, total, deposit), the house rules and the cancellation policy from the booking snapshot. A SHA-256 fingerprint of the text is stored; the staff page warns if the text and fingerprint ever disagree.
- The guest reads and signs from the trip page (`/stay/trips/<token>/agreement`): full name plus a consent box. Stored with the signature: time, IP address, browser, and the version signed. Only the version the guest was shown can be signed.
- Staff can re-issue an unsigned agreement (it's voided, a new version is made with today's wording). A signed agreement is final, and stays signed if the stay is later cancelled. Cancelling or declining voids an unsigned one.
- Database: text, fingerprint, version and stay can't change; pending → signed or void only; signed and void are final; never deleted; one current agreement per stay.
- The wording is edited at Short-Term → Agreements → Edit wording, by someone with listing rights on every property. Until then a plain starter text is used. **It is general wording, not legal advice; the owner should have it checked for their state.**
- Confirmation and "request accepted" emails ask the guest to sign. "Needs attention" shows stays arriving within 2 days with an unsigned agreement.

**D-066 · Security deposits are a record, not money the app holds.**
- When a confirmed stay's listing has a deposit, a deposit record is made: Expected → Received (date, method, reference) → Returned, Partly kept or Kept (date, amount kept and a reason). Cancelled or declined before it was received: "Not needed".
- Database: the amount matches the booking and can't change; kept amounts must fit the outcome (none when returned, some but not all when partly kept, all when kept, with a reason); forward-only states; settled is final; never deleted.
- "Needs attention" shows a deposit not received within 2 days of arrival, and a received deposit still held after the stay ended or was cancelled. The guest's trip page shows the deposit's status and any amount kept with the reason.
- Damage claims beyond the deposit are not built (inventory: "Later").

**D-067 · Cleaning tasks: one turnover clean per confirmed stay, plus any work staff add.**
- A turnover clean is made with the stay: due on the check-out day, ready by the listing's check-in time, with a 9-step starter checklist. One per stay (unique key). It's cancelled if the stay is cancelled or declined while still to do; a no-show keeps it (the unit still needs checking).
- Staff add other tasks (turnover clean, inspection, maintenance, other) on short-term units they can access, with due date and time, priority, assignee, notes and checklist. Assignees must be able to see that property's tasks.
- Task page: tick, add and remove checklist steps (row-locked, so two people ticking at once don't undo each other), start, take it, mark done with notes, cancel, reopen. It shows the next arrival on the unit (dates only), so a cleaner knows the deadline without guest details.
- Uses the existing `tasks.view`/`tasks.manage` permissions, so the Staff role and the Cleaner role template can work tasks. Agreements use the reservation permissions; deposits use stay payments.
- The `stays` job (every 15 minutes) also fills in anything a confirmed stay is missing (agreement, deposit record, turnover clean) and tidies after closed stays, so stays booked before this change, and the demo stays, get them too.

## Owner answers (2026-12-08)

**D-068 · What the owner decided on the open questions, and what it adds to the build.**
- **Roles (D-028):** several roles per user is wanted eventually, but not now. Unchanged: one role per user.
- **Email:** yes, wherever the app can send it. An Admin → Email page shows whether email is set up and sends a test; "How to set up email" opens a pop-up with the steps, taking no space on the page. Sender for real use: the owner's own address, kept only in the server's settings, never in the repo.
- **Late fees, long-term (replaces D-049's wait):** a late fee as a flat amount or a percent of the rent, after a grace period in days. Added once per invoice by the daily job.
- **Unpaid stays, short-term:** not a fee. If a stay isn't paid by its due date, the hold lapses after a set number of days and the dates open for booking again.
- **Co-tenants:** yes. Everyone on one lease is a household: one primary tenant and co-tenants (family members). Separate units mean separate leases and separate tenants; one active lease per unit, and the unit's capacity caps the household (already built, D-034). Co-tenants get the rent emails too.
- **Staff emails:** yes: new bookings and requests, guest messages, tenant payment reports and repair requests.
- **Online payments in the app:** not wanted. Payment links plus manual recording stay (D-020).
- **Agreements:** the owner's own agreement files are uploaded under Admin, separately for long-term and short-term, and assigned per property (properties may be in different states). The assigned file is attached when a lease starts or a stay is confirmed. The built-in wording (D-065) is used only when no file is assigned.
- **Hosting:** Railway.
- **Exportable report:** in the layout of the owner's "12-Month Income Statement Format" workbook. (The copy received on 2026-12-08 was empty; waiting for a saved copy or screenshots.)

## Phase 3: short-term, slice 4: Today and reports (2026-12-08)

**D-069 · The Short-Term home is "Today"; Reports measure nights, rates and revenue.**
- **Today** (`/st`): arrivals and departures today (with times, guests, unsigned agreements, money still owed), in house, tasks due by today (overdue flagged), stays that need attention (same reasons as the reservations list), the next 7 days of arrivals, and money owed on live stays. A button links to requests waiting for an answer. Respects the property switcher. Someone who can see tasks but not reservations (the Cleaner template) is sent to Tasks → Today instead.
- **Reports** (`/st/reports`, needs `st.reports.view`; the Staff role doesn't have it): This month / quarter / year / last year or chosen dates, all or one short-term property.
  - *Nights for sale*: each short-term unit with a listing that isn't archived, from the day its first listing went live, less nights closed by the owner (owner block, maintenance).
  - *Nights sold*: stays that went ahead or were kept (confirmed, in stay, completed, no-show); cancelled and declined stays don't count.
  - *Room revenue*: lodging after discounts, before fees and taxes, spread evenly over the stay's nights, so a stay across two months counts in both.
  - *Occupancy* = sold ÷ for sale; *average nightly rate* (ADR) = room revenue ÷ nights sold; *revenue per available night* (RevPAR) = room revenue ÷ nights for sale. *Received* = stay payments by the day received.
  - By month, by unit, task health (due, done and on time, open, overdue, cancelled) and a CSV download. The owner's 12-month income statement export comes with the owner's template (D-068).

**D-070 · The 12-month income statement, in the owner's workbook layout.**
- Long-Term → Reports and Short-Term → Reports both have **Income Statement**: an Excel file for the calendar year of the chosen period (and the chosen property, if any). Same layout as the owner's template: title block, Account / Account Name, 12 month columns marked *Actual* (months already ended) or *Open*, Total and % of Revenue, subtotals, the shaded Net Income line; Arial 9, whole-dollar format; live Excel formulas (SUM, SUBTOTAL, % of revenue) with their values stored too.
- **Cash basis**, by the day money was received:
  - 4100 Long-Term Rent, 4200 Late Fees, 4300 Other Tenant Charges: confirmed tenant payments, split by what the paid invoice was for (rent lines; late-fee lines and charges whose reason mentions "late"; everything else). Money not yet applied to an invoice counts as rent.
  - 4400 Short-Term Rentals: stay payments split in proportion to the stay's lodging (4400-0100) and guest fees (4400-0200). Lodging taxes collected are left out of income and shown as a memo line under Net Income.
  - 4600 Kept Security Deposits: amounts kept when a deposit is settled (both modules).
  - Operating expenses: one line per expense category, from expenses recorded in the app. **Expense tracking is optional** (owner, 2026-12-08: expenses will probably be kept elsewhere); with no categories the section shows one zero line.
  - The template's Cost of Goods Sold and Gross Profit rows are left out: a rental business has no cost of goods here. Other Income (8100) is kept with zeros.
- Sections follow permissions: long-term lines need long-term reports and payments; short-term lines need short-term reports and payments; expenses need expense access. Staff without reports can't download it.
- Library: ExcelJS (MIT). `npm audit` flags old dependencies it uses for *reading* and unzipping workbooks; the app only writes them.

**D-071 · Email: provider-neutral; automatic where it must be, reviewed where it can be (agreed 2026-12-08).**
- The owner's other app drafts emails in Zoho Mail for him to send by hand; he's fine with that but doesn't want this app tied to Zoho.
- Proposal: the app sends through any standard provider (SMTP from any mailbox, or an HTTPS sending service such as Resend, which also works on Railway plans that block SMTP). No dependency on one company.
- Emails that must go out at once send automatically: sign-in and password links, tenant invites, guest booking confirmations and trip links, agreement requests, and **late-fee notices** (owner: the urgency helps; he can follow up himself to say it was automatic and give more time).
- Emails that can wait (rent reminders, messages to tenants) can optionally be held in an in-app **Outbox** for the owner to read, edit and send, the same way the Zoho drafts work.

## The owner's requests, 1: agreement files (2026-12-08)

**D-072 · The owner's own agreement files, chosen per property.**
- **Admin → Agreements** (needs company settings on every property): upload PDF or Word files (10 MB), one list for long-term leases and one for short-term stays. One of each kind is the **default**; the first upload of a kind becomes it. Rename, make default, retire. Files are never deleted (the database refuses); retiring stops them being offered, and properties that chose one go back to the default.
- **By property**: each property can name its own long-term and short-term agreement (for properties in different states). The database checks the choice is the right kind, the same company and not retired. Otherwise the default is used.
- **Long term**: when a lease starts (new, renewed or moved to another unit, not when a co-tenant joins), the agreement is added to the lease's documents as *Lease agreement*, shared with the tenant in their portal. It points at the same stored file; deleting the lease's copy never removes the file.
- **Short term**: when a stay is confirmed (or its agreement re-issued), the agreement record stores the file, its SHA-256 fingerprint and which agreement it came from, all frozen by the database. The agreement text names the document and its fingerprint instead of the built-in terms; the guest opens the file from the trip page (a trip-link-only download) and ticks "I have read this agreement, including the attached document". Staff see the file on the agreement page; if the stored file's fingerprint no longer matches, the page warns. With no file assigned, stays keep the built-in wording (D-066) and leases get no attachment.
- Dev note: the database client now replaces itself after `prisma generate`, so a running dev server picks up new tables without a restart.

## The owner's requests, 2: late fees (2026-12-08)

**D-073 · Automatic late fees on long-term rent.**
- **Rule**: Long-Term → Payments → *Late fees* (company settings): no fee, a flat amount ($0.01 to $10,000), or a percentage of the invoice's rent (up to 100%), after a grace period of 0 to 60 days. A lease can have its own rule or none (lease overview → Late fee → Change); renewals and unit moves keep it.
- **When**: the hourly job, from 8 a.m. company time, adds the fee the day after the grace period ends if a rent invoice still has a balance (due the 1st, 5 days' grace: added on the 7th). Only rent invoices; one-off bills never get one.
- **How**: a *Late fee* line on that invoice (so the balance, the tenant portal and the income statement's 4200 Late Fees all include it). At most once per invoice: the invoice is marked with the day, and the database refuses to change or clear the mark.
- **No backdating**: rent that was already late when the rule was turned on (or when a lease got its own rule) is never charged.
- **Notice**: an email to everyone on the lease with an address (primary and co-tenants), sent automatically as agreed in D-071; it says it was automatic and invites the tenant to get in touch. Logged once per tenant per invoice.
- **Waive**: *Waive Late Fee* on the invoice adds a credit for the fee ("Late fee waived"); the fee line stays on record. Once per invoice.

## The owner's requests, 3: unpaid short-term holds (2026-12-08)

**D-074 · An unpaid stay loses its hold (replaces "never auto-cancels" in D-022).**
- Each listing has *Release unpaid stays after* (days after payment is due; default 2, 1 to 30, blank = off and staff decide).
- The release time is fixed on the stay when it's booked, or when a request is accepted (acceptance also restarts the payment clock, as the checkout page already promised). Stays booked before this change have none and are never released automatically.
- The 15-minute stays job cancels a confirmed stay with **nothing** paid once its release time passes: reason "No payment was received by the payment deadline…", nights reopened, unsigned agreement voided, expected deposit and turnover clean cancelled, guest emailed. No fee. A stay with any payment recorded is left to staff.
- Guests are told up front: on the checkout page, in the booking/acceptance email and in the payment reminder. Staff see the release time on the reservation.

## The owner's requests, 4: co-tenants (2026-12-08)

**D-075 · Co-tenants are the household on one lease; they get the rent emails.**
- Everyone on one lease is one household: the primary tenant plus co-tenants (already labelled that way on the lease, and each can use the tenant portal for that lease). Separate units are separate leases, each with its own tenants; one active lease per unit and the unit's capacity were already enforced.
- Rent reminders (automatic and *Send Reminder*) and late-fee notices (D-073) now go to everyone on the lease with an email address, logged once per person. The primary tenant's reminder log keys are unchanged, so nothing already sent is repeated.

## The owner's requests, 5: staff emails (2026-12-08)

**D-076 · Staff are emailed about new things that need them.**
- Four emails: a booking or booking request from the website (not ones staff enter themselves); a guest message (at most one per conversation per burst: none if the guest already wrote in the last 30 minutes with no reply since); a payment reported by a tenant in the portal; a repair request from the portal (marked urgent when the tenant says so). Each links to the item in the app.
- Recipients: active staff whose role has the permission to act on it (reservations.manage, messages.view, payments.verify, maintenance.update) and who can see that property. Each person can turn any of them off under My Account → Notifications (all on by default; only the emails their role could get are listed).
- Sending never blocks or fails what the guest or tenant did. They go through the same mail setup as every other email (D-071), so until email is set up they appear in the server log only.
- The bell in the top bar stays a placeholder; an in-app notification list wasn't asked for.

## The owner's requests, 6: email setup (2026-12-08)

**D-077 · Admin → Email: sending setup, a test send and an Outbox.**
- Drivers: `log` (default, prints to the server log), `smtp`, and `resend` (Resend's HTTPS API, for hosts such as Railway that block email ports). `MAIL_REPLY_TO` sets where replies go. All settings, including passwords and keys, stay in the environment (`.env` locally, Railway Variables in production); the app never stores or shows them. The owner's own address goes only in the local `.env`.
- Admin → Email (settings.manage): what sends the mail and what's missing, a Send Test Email button (to the signed-in person), and "How to set up email" in a pop-up (Resend steps, SMTP for Gmail and Outlook/Hotmail, the Railway port note).
- Outbox: with "Review before sending" on (Payments → Rent Reminders), automatic rent reminders and late-fee notices are held instead of sent. Staff open one, edit the subject or text if they like, and send it, or discard it; or send all. An edited email goes as plain text (links stay clickable). Sending a held reminder marks it delivered on the invoice; a held one shows "waiting in the Outbox". Reminders staff send by hand go out at once.
- Each held email is claimed before it is sent, so two clicks never send it twice. Its body is kept only while it is held: a database check refuses a body on any other status, because bodies carry payment links.
- Emails now carry their company, so the page lists only that company's Outbox and recent emails. Sign-in links (invites, password resets) stay without one and aren't listed.
- Not done: messages to tenants from staff (there is no such feature yet); the Outbox holds rent reminders and late-fee notices only.

## The owner's requests, 7: Railway (2026-12-08)

**D-078 · Deploying to Railway, and first-run setup without demo data.**
- `railway.json` builds the existing Dockerfile and uses `/api/health` as the health check. `docs/DEPLOY-RAILWAY.md` is the step-by-step guide: Postgres, variables, Resend for email (Railway blocks SMTP on cheaper plans), a volume or S3 for files, backups, updates.
- `prisma/setup.ts` (run on start when `RUN_SETUP=true`) creates the company, the system roles and the owner as an invited user, and prints a one-time link (7 days) to the deploy log. The owner chooses their password through the normal invite page, so no password is ever put in a setting. Running it again changes nothing, except that an owner who never used the link gets a new one and the old one stops working.
- The in-container timer now also runs the `stays` job (every 15 minutes): quote expiry, stay payment reminders and releasing unpaid holds (D-074) had been left out of it.
- The production image hadn't built since the guest site was added: the `/stay` layout read the company from the database while pages were pre-built, where there is no database. It now waits for a request (`connection()`), so the site name is also always current. The guest site's tab title no longer gets the staff app's "· Rentals" suffix.
- Uploaded files on Railway need a volume at `/app/storage` (with `RAILWAY_RUN_UID=0`, since the image runs as a non-root user) or S3-compatible storage; otherwise they are lost on redeploy.

## Short-term units from the UI (2026-12-08)

**D-079 · Staff choose a unit's type (long-term or short-term) when adding or editing it.**
- Before this, every unit made in the app was long-term, so on a database without the demo seed the whole short-term side had no units to list.
- `unitInput.kind` defaults to long-term when creating. An edit that leaves it out keeps the unit's current type.
- Changing the type is refused when it would orphan records: to short-term if the unit has any lease or rent rate; to long-term if it has a live listing or any reservation. An archived listing doesn't count. The form locks the field and says why.
- A property's unit list and the unit page now show both types (with a Type badge). Short-term units don't offer Assign Tenant, Asking Rent or the Rates and Lease History tabs, and the server refuses a rent rate on them ("priced on their listing"). Occupancy figures, the property's long-term unit count and the new-lease picker stay long-term only.
- New Listing with no short-term units at all now says so and links to Properties.

## Lease end dates and month-to-month rollover (2026-12-08)

**D-080 · Every new lease has an end date, and can continue month-to-month after it.** Replaces "no end date = month-to-month" (D-037).
- Before: a fixed-term lease became Expired the day after its end date and its rent invoices stopped, even when the tenant was still there on holdover.
- New leases need an end date. The form adds "Continues month-to-month after this date", checked by default, since holdover is the normal outcome. Adding a co-tenant to an existing lease needs no end date.
- A lease that continues month-to-month stays Active past its end date and keeps billing full periods at full rent. It needs both changes: billing treats it as open-ended, and the expiry job skips it. Either one alone stops its invoices.
- Older leases saved without an end date are kept as they are (no backfill). They show as "Month-to-month", can't be renewed, and must be given an end date the first time they're edited; the checkbox starts checked for them.
- Shown as "06/01/2025 – 05/31/2026", "…, then month-to-month", or "Month-to-month".
- Leases that roll over aren't counted in "expiring soon" or listed as "Lease ends…" on the dashboard; the lease list stats count them separately as `rolling`.
- Renewing a rolling lease after its end date: its unpaid holdover rent invoices are voided and the new lease bills those periods at the new rent, so nothing is billed twice. If some holdover months were paid, the new term starts after them. Renewal and moving to another unit carry the setting over.

## Units that are both leased and booked nightly (2026-12-08)

**D-081 · A unit can be "Both": leased part of the year and booked by guests the rest (a beach unit rented nightly in summer and leased off-season).**
- New unit type `both`, shown as "Both". It appears everywhere long-term units do (assign tenant, rates, lease history, maintenance, dashboard counts) and everywhere short-term units do (listings, calendar, reports, tasks).
- Every active lease on a Both unit owns a calendar block (reason `lease`, linked to the lease) over [start date, end date). The existing exclusion constraint `calendar_block_no_overlap` then refuses a lease and a stay that share a night, from either side. No new overlap logic. A check constraint keeps `leaseId` set exactly when the reason is `lease`.
- No turnover gap: a guest can check in on the lease's last day.
- A lease on a Both unit must have a fixed end date and can't continue month-to-month (D-080), or the unit could never go back to nightly bookings. The lease forms turn that box off for these units.
- Lifecycle: creating a lease writes its block in the same transaction. Changing the end date moves it. Renewal gives the new lease a block starting on the old lease's last day, so no single free night falls between the terms. Move-out releases it (or shortens it to the move-out date if that's still ahead). Moving tenants to a Both unit writes one there.
- A clash is a readable error naming what's in the way, e.g. "Those dates overlap a guest stay (ABC123), 06/10/2027 – 06/12/2027". Guests on the booking site still only see that the nights are booked. A lost race on the constraint gets the same handling the booking path already used.
- The listing stays published during a lease: guests see the unit and can book dates after the lease.
- The calendar shows lease nights as striped violet bars labelled "Lease · tenant name", with a link to the lease. They can't be released from the calendar.
- Changing type: any unit can become Both. Its active leases must then have fixed, non-rolling end dates, and they get their blocks then. Leaving Both follows the old rules: to Long-term needs no live listing or reservations, to Short-term needs no leases or rates. Lease blocks are released on the way to Long-term. Asking rent is refused only on Short-term units.
- A Both unit's page shows a Seasons panel: the current or next lease and the next guest stay side by side.

**D-082 · Calendar occupancy counts lease nights and covers the whole year.**
- The Calendar's Occupancy tile is for the calendar year of the month shown: guest nights plus lease nights booked in that year ÷ nights available. Available is every unit's nights in the year less the nights closed by an owner block or maintenance (the rule Reports already used); preparation nights stay available. Staff close nights with Calendar → Hold nights. The hint gives the counts and how many were leased. Each unit row's monthly "% booked" uses the same rule for that month.
- Reports (D-069) keep the lodging definitions: lease nights are taken out of "nights for sale", like owner blocks, rather than counted as sold, so the average nightly rate and revenue per available night stay about guest stays.

**D-083 · Staff can keep an unpaid stay's hold.**
- "Keep this hold" on a reservation clears its release time, so the unpaid-release job (D-074) no longer cancels it. It's offered only while the page says "released … if unpaid": a confirmed stay with nothing paid and a release time set. It needs the stay-payments permission and is audited as `reservation.keep_hold`.
- The balance and due date stay on the page; only the release line goes. There's no way to turn the release back on: cancel and rebook if needed. The release job itself is unchanged.

**D-084 · In-app notifications for staff, tenants and guests.**
- One `Notification` table. Each row belongs to one person: a staff user (the bell), a tenant (portal → Notifications), or a guest's stay (the trip page, "Emails we've sent you"). A database check keeps the recipient matching the audience. Rows never hold a link with a secret; `href` is a path inside the app.
- Staff: every notice shows under the bell. Email is opt-in per kind under My Account → Notifications, and only urgent repairs are emailed by default (existing users were reset to that). While no email service is connected (the `log` driver), nothing is emailed to staff at all. "Emails that couldn't be sent" is in-app only, so a failure never loops.
- Staff kinds and who gets them (by role permission, and only for properties they can see): new bookings, cancelled stays (not to whoever cancelled), unpaid stays a day before release, guest messages, agreements signed or unsigned 3 days before check-in, deposits to settle after check-out, the Wednesday weekly report, tenant payment reports, late rent (the day after it was due), late fees charged, leases ending (60 and 30 days, and when one goes month-to-month), repair requests, urgent repairs, emails waiting in the Outbox (once a day), and failed emails.
- Tenants: a payment confirmed (or recorded by staff), a payment questioned (with the reason), repair updates on their own requests, late fees, and the lease-ending heads-up 60 days out. Each goes to the portal and, if they have an email, by email too. Every rent reminder and late-fee email also gets an in-app copy once it's actually sent (held ones when released from the Outbox). Tenants with no email still get the late fee in the portal.
- Guests: every email about their stay keeps a copy on the trip page. Sign-in, invite and password emails are email only.
- In-app copies are the email text with the greeting and every link removed; "the link below" becomes "the link in the email".
- The hourly `notices` job sends the scheduled ones. Each event has a key, so reruns and two runners never repeat one, and a 14-day look-back stops the first run from announcing everything that was ever late. The weekly report goes out Wednesdays from 7 a.m. company time and covers the next 7 days: guest check-ins and check-outs, tenant move-ins and move-outs, filtered to what each person can see. It's sent even when the week is empty.

**D-085 · Guest booking redesign (owner, 2026-12-08). Plan; built in six steps.**
The listing form and rate plans confused the owner. The guest site should look like the owner's current Shore Rentals listing page, and guests send requests that staff confirm by hand.
1. **The unit page holds the booking page.** No separate "Listing" for staff: a short-term or "both" unit gets a **Booking site** tab with:
   - description
   - photos
   - bedroom details
   - amenities, activities and features (fixed lists with icons, plus your own)
   - house rules and additional information
   - pets allowed
   - check-in and check-out times
   - deposits (standard, with pets, short stays)
   - cleaning and other fees, and the cancellation policy
   - contact name, email and phone (a blank one isn't shown)
   - a "Show on booking site" switch

   The title is the unit name. These fields are removed:
   - minimum and maximum stay
   - advance notice
   - booking window
   - the per-unit payment link (a shared Payments page for tenants and guests comes later)
   - per-unit payment terms

   The `Listing` row stays in the database as the storage for this tab, one per unit.
2. **Prices are date ranges with a total** ("Jun 12 → Jun 19 · $2,750"), not nightly rates.
   - A "fill weeks" tool creates a run of weeks at once.
   - Optional nightly and monthly fallbacks cover dates with no range. No yearly; that's a lease.
   - Dates with no price can still be requested: "price to be confirmed".
   - A per-unit changeover rule (on or off, check-in weekday, check-out weekday, the part of the year it applies to) limits which stays can be requested, e.g. Sat→Sat in summer, Mon→Fri.
   - Rate plans, seasons and weekly/monthly discounts are retired.
3. **Guest home** keeps the unit list. A search by check-in, check-out, adults and children hides units that are booked or too small. Each card shows: photo, sleeps, beds and baths, "from $X", pets Yes/No, View.
4. **Guest unit page** follows the Shore Rentals page:
   - Prev / "n of N" / Next
   - photo slider with thumbnails
   - details strip with icons
   - description
   - bedroom cards
   - location with an OpenStreetMap map
   - check-in and check-out times
   - prices, available dates and booked ("Reserved") ones, in a pop-up, generated, never typed
   - additional information
   - fees and policy
   - icon lists
   - a right-hand "Contact & Prices" box with the availability calendar (available, booked, check-in, check-out), the price for the chosen dates, and the contact details
   - other units at the bottom
   
   We match its look and colors (the owner asked), but not Shore Rentals' name, logo or image files.
5. **Requests only.** The guest sends a request, and the dates are held: "We'll reply within 72 hours." Staff accept or decline. Payment is arranged by people, not the app. An unanswered request keeps holding the dates, and staff get a reminder after 72 hours. Guests can keep using the private trip link, or make an account with a password to see all their trips.
6. **Payments page** shared by tenants and guests. Built as D-086.

### D-085 notes (steps 3–4)
- The guest site's colors and type follow the owner's Shore Rentals page. This is an owner-requested exception to D-026, the neutral Openfront look. No Shore Rentals name, logo or image files are used, and the icons are lucide.
- The rental's full street address and map are public on its page, as on the Shore Rentals page. (Trip pages used to show the address only after confirmation.)
- Map pins come from OpenStreetMap: Nominatim for the lookup, which is cached on Property with the address it was found for, and its tiles for the map. Only the street address is sent.

### D-085 notes (step 5)
- **Guests only send requests.** The old "instant" mode remains in code only for listings still set that way, and the migration moved them all to request mode.
- **Price on accept.** It's stored as `Reservation.adjustmentCents` plus one "adjustment" line, so total = lodging + fees + taxes + adjustment. The database guard allows it only while the stay is pending.
- **Guest accounts** use their own tables (`GuestAccount`, `GuestSession`) and their own cookie (`rp_guest`, path /stay). Trips are joined to an account by holding the trip, never by matching email, because email addresses aren't verified. No password reset until email is connected; trip links are the fallback.

**D-086 · One Payment page for tenants and guests (owner, D-085 step 6).** The owner asked for "a Payment page that functions for tenants as well as guests" instead of per-listing links. The app still takes no payments (D-020).
- The company keeps a list of payment methods (`PaymentOption`: a required name; an optional https link and optional description; order; shown or hidden) and a note. Both are edited in Admin → Payment page.
- The public `/pay` page lists them. Links to it carry `ref` (invoice number or confirmation code) and `amount`, which only label the page, are checked against a strict pattern, and are never looked up.
- **Precedence:**
  - For a lease, its own payment link (D-039) still wins, because staff set it on purpose for that lease; blank means the Payment page.
  - For a stay, the Payment page wins over a link copied from an old listing, because the owner wants no per-listing links.

## Email from Gmail (2026-12-30)

**D-087 · The app can send from a connected Gmail account (owner).** The owner has no domain, which Resend needs, and chose a free Gmail account for the rentals, with replies going to their usual inbox (`MAIL_REPLY_TO`).
- **`MAIL_DRIVER=gmail`** sends through Gmail's API over HTTPS, so Railway's block on email ports doesn't matter. The Google client ID and secret stay in the environment (D-077).
- **Connect Gmail** in Admin → Email (settings.manage) uses Google's sign-in, with a one-time state and PKCE. The app asks only to send and to know the address; it can't read the mailbox.
- **One change to D-077's "never stores" rule:** Google's refresh token has to be stored, in `GmailConnection`. It is encrypted (AES-256-GCM, key derived from `SESSION_SECRET`), and never shown or logged. There is one connection for the whole app, as with the other drivers.
- **When Google refuses the connection** (password changed, access removed), it is marked broken: a red warning in Admin → Email and one in-app notice to staff. Reconnecting, or an email that goes out, clears it. A temporary error fails only that email.
- **While it isn't working**, emails held in the Outbox can't be sent, so their text isn't lost, and staff notices stay in the app. Other emails are recorded as failed and are not retried.
- `smtp` and `resend` are unchanged; moving to Resend later is only a change of variables.

**D-088 · Say truthfully whether an email went out, and send failed ones again (owner, 2026-12-31).**
- **Messages:** portal and staff invites, password reset links, rent reminders, new, accepted, declined and cancelled stays, and host messages now report the real result. The change is saved either way; if the email failed, staff see a warning instead of "sent". An email only written to the server log (`MAIL_DRIVER=log`) counts as not sent. A tenant's page shows "Invite not sent" until an invite goes out.
- **Sending again:** Admin → Email → "Didn't go out" lists tenant and guest emails that failed, with the reason. Staff review one, edit it if needed, and send or discard it. There is no "send all", because a reminder can be out of date by then.
- **What is kept:** D-077 kept an email's text only while it was held. A failed tenant or guest email now keeps it too, for up to 30 days, until it is sent or discarded. Sign-in emails (invites, password resets) carry one-time links and are still never kept; they have their own Resend buttons.
- **Signed-out pages** (forgot password, find my trip) say email isn't working when Gmail is disconnected. The answer is the same for every address, so it doesn't show who has an account.
- Not done: automatic retries.

## Phones and tablets (2026-12-31)

**D-089 · The app works on phones and tablets, with a bottom bar like the Acres app (owner).** The owner asked for every part of the app to suit phones and tablets, and to copy how Acres puts section icons along the bottom, each opening a card of its pages.
- **Bottom bar below 1024px, sidebar from 1024px up.** Staff see the areas they may open (Long-Term, Short-Term, Admin). Tapping one opens a card of its pages; tapping outside, Escape or picking a page closes it. Someone with a single area gets its main pages as icons instead, with More for the rest.
- **Tenants** have Home, Billing, Repairs, Lease and More. **Guests** have Rentals, My trips and Help (find a trip, how to pay, call, email).
- **Lists turn into cards by their own width** (a container query at 56.5rem), not the screen's, so an iPad on its side with the sidebar open gets them too. Headings are hidden then, so a "Sort by" box takes their place.
- **Touch:** controls are at least 44px and text boxes use 16px text (smaller makes iPhones zoom in) on phones and any touch screen. Small links keep their look, but take taps from a little way around them (`tap` in `globals.css`).
- **The breadcrumb is hidden on phones** when the page has its own title or back link.
- The month calendar still scrolls sideways inside its box on phones and small tablets; it opens at today.

**D-090 · A welcome page before signing in (owner, 2026-12-31).** Signed-out visitors to "/" choose Sign in as Staff or Sign in as Tenant, with a link to the guest booking site. Before, "/" went straight to the staff sign-in, which refuses tenants without saying why. The two sign-in pages also link to each other. Links to a staff page still go to the staff sign-in, then on to that page.

**D-091 · Company name and contact details in Admin → Company (owner, 2027-01-01).** They could only be set when the app was first installed, so the live site had no phone or email to show. People with "Company settings" can now edit the name, legal name, booking site name, phone, email and mailing address. A blank phone or email is simply not shown.
