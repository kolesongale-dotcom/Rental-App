# Status

## Current phase: 3 (Short-Term). All four slices are built and checked, plus the income statement export (D-070). Now: the owner's requests of 2026-12-08 (D-068). Done: agreement files (D-072), late fees (D-073), unpaid short-term holds (D-074), co-tenant emails (D-075), staff emails (D-076), email setup and Outbox (D-077), Railway (D-078). Now: the guest booking redesign (D-085) is done, all 6 steps. Multiple roles per user is deferred.

### Phones and tablets (2026-12-31, D-089)
- `src/components/shell/bottom-bar.tsx` (shared), `staff-bottom-bar.tsx`, `src/components/stay/bottom-bar.tsx`, the portal's `nav.tsx`; card lists and touch sizes in `globals.css`.
- Checked: all 79 pages at 390 and 820 wide (none scrolls sideways, no errors); pop-ups, forms, booking, dark mode, 320 wide and sideways screens by eye; new `tests/e2e/bottom-bar.spec.ts`. Not tried on a real iPhone, iPad or Android device.
- The demo seed made the cabin bookable instantly, which no longer matches D-085; it now takes requests, so the guest and stay browser tests pass again.

### Truthful email messages and sending again (2026-12-31, D-088)
- `src/lib/mail/index.ts` (`reallySent`, failed emails keep their text), Admin → Email → "Didn't go out", staff actions, migration `20261231120000_resend_failed_email`.
- Checked: `tests/integration/email-failures.test.ts` (8), one more test in `booking-requests.test.ts`. The portal browser test was updated but not run.

### Email from Gmail (2026-12-30, D-087)
- `src/lib/mail/gmail.ts`, `src/app/api/mail/google/` (connect, callback), Admin → Email (Connect, Change, Disconnect, warnings, help), migration `20261230120000_gmail_connection`. Setup steps are in `docs/DEPLOY-RAILWAY.md`.
- Checked: `tests/integration/gmail.test.ts` (12, with Google faked), and Admin → Email in a browser on desktop and phone sizes. Connected on the live app by the owner on 2026-12-31; the test email arrived.
- Known: 3 tests in `tests/integration/notifications.test.ts` fail on some calendar dates; this was so before this change.

### Booking redesign, step 6: one Payment page for tenants and guests (2026-12-08, D-086)
- **Admin → Payment page** (needs "Company settings"):
  - payment methods: each needs only a name; a link (https) and a description are optional (owner, 2026-12-08)
  - reorder, hide or remove them
  - a note shown at the top of the page
  - "How this works" opens in a pop-up
  - migration `20261208210000_payment_page`
- **`/pay`** is the public page everyone sees. It shows the amount and the reference to quote (invoice number or confirmation code) when the link carries them, then the ways to pay and what to do after paying. Nothing is looked up from the link, and the app still takes no payments.
- Where people are sent:
  - **Tenants:** Pay Online in the portal, rent reminders and late-fee emails use the lease's own payment link if it has one, otherwise the Payment page. The lease form's hint now says to leave the link blank to use the shared page.
  - **Guests:** the trip page and the accepted and payment-reminder emails use the Payment page. Old per-listing links are only a fallback when the Payment page has no ways to pay. With neither, guests are told "We'll be in touch about how to pay."
- Checked: `tests/integration/payment-page.test.ts` (6). Not seen in a browser: the dev server wasn't restarted after the earlier crash.

### Booking redesign, step 5: requests only (2026-12-08)
- Guests only send requests, which hold the dates ("We'll reply within 72 hours"). Migration `20261208200100_requests_only` moved every page to request mode. Checkout, the trip page and the emails no longer promise a payment link: once accepted, payment is arranged with the guest.
- **Accept Request** has a "Total for the stay" box:
  - required when the price was "to be confirmed"
  - pre-filled with the quoted total otherwise
  - a changed total is added as one "adjustment" money line (lines stay append-only)
  - the database lets the total change only while the stay is still a request (migration `20261208200000_booking_requests`)
- A request with no answer after 72 hours keeps holding its dates, and staff get one "Booking requests waiting 72 hours" notice. It's a new notice type in each person's notice settings.
- **Optional guest accounts** ("My trips" at `/stay/account`):
  - a guest can set a password at checkout, or sign in or make an account from a trip page
  - an account only holds trips saved to it by someone holding that trip (its checkout or its trip link). Email alone never joins a trip to an account, because emails aren't verified while no email service is connected.
  - trip links keep working without an account
  - there's no "forgot password" email yet
- The browser tests in `tests/e2e/` (guest, stay-ops, stays) were updated for the new flow but haven't been run.
- Checked: `tests/integration/booking-requests.test.ts` (8) and the full suite.
- Not seen in a browser: checkout, the trip page account box and /stay/account. The dev server's worker process crashed on Windows (error 0xC0000142, likely low on resources) and wasn't restarted.

### Booking redesign, steps 3–4: guest home and unit page (2026-12-08)
- The guest site (`/stay`) now looks like the owner's Shore Rentals listing page, as asked:
  - light gray page and white panel
  - blue titles and buttons
  - gray section bars
- **Home:** search by check-in, check-out, adults and children. Units that are booked or too small are hidden, and each remaining unit shows its price for those dates. Each card shows photo, sleeps, beds, baths, pets Yes/No, "from $X / night" and View.
- **Unit page:**
  - Prev / "n of N" / Next
  - photo slider with thumbnails
  - Details strip
  - description
  - a **Pricing & availability** pop-up, generated from the set prices and the calendar ("Reserved" or the price)
  - Bedroom Details cards
  - Rental Location with an OpenStreetMap map
  - Check In - Check Out Time
  - Additional Information, with deposits and house rules
  - Fees & Policy
  - Amenities, Features and Activities with icons
  - More Rentals
  - the sticky **Contact & Prices** box: calendar in the Shore colors (Available green, Booked blue, CheckIn/CheckOut halves), Expand Calendar, guests, the live price "approx.", Request dates, and the contact details that are switched on
- Map pins come from the property address via OpenStreetMap's Nominatim, looked up once and kept on the property (migration `20261208190000_property_map`). Only the address is sent. `GEOCODER=off` turns the lookup off.
- New dependency: `leaflet`.
- Checked: `tests/integration/prices.test.ts` (search hides booked or small units; the pop-up data marks reserved periods). Looked at in a browser on the dev seed: the home page, the unit page, picking dates (price shown), the pop-up, and request → checkout.

### Booking redesign, step 2: date-range prices (2026-12-08)
- Migration `20261208180000_stay_prices`: a `StayPrice` table (a total for a check-in → check-out range; ranges on a unit can't overlap, enforced by the database), monthly price and changeover-rule columns on `Listing`. Each default rate plan's nightly price was copied to its unit.
- Pricing (`src/lib/stays/range-pricing.ts`, `priceStay` in `booking.ts`):
  - stays made of whole set ranges cost exactly their totals
  - part of a range is pro-rated and marked "approx."
  - other nights use the nightly price, or the monthly price on stays of 28+ nights
  - with no price at all, the stay is "to be confirmed" and can still be requested
  - deposits pick the pets or short-stay amount when set
  - guests must follow the changeover rule and can't bring pets where none are allowed; staff aren't held to either
  - minimum stay is no longer enforced
- Each short-term unit has a **Prices** tab: the list of set prices (add, edit, select and remove, show past), **Fill weeks**, the "Stays run" rule, nightly and monthly prices, and Check a price.
- **Short-Term → Prices** (formerly Rates) lists each unit's prices and keeps the cancellation policies.
- Rate plans, seasons and their pages are gone. The tables stay in the database, unused.
- Checked: `tests/integration/prices.test.ts` (8) and `tests/unit/range-pricing.test.ts` (7); stays and reservations tests updated. Not yet looked at in a browser.

### Booking redesign, step 1: the booking page lives on the unit (2026-12-08)
- Migration `20261208170000_unit_booking_page`: new booking-page fields on `Listing` and a `ListingPhoto` table; minimum and maximum stay, advance notice and booking window reset to "no limit"; titles set to the unit names.
- Short-term and "both" units have a **Booking Site** tab with:
  - photos, shrunk to 2000 px JPEGs on upload (`sharp`), public at `/stay/photos/:id` only once the page is showing
  - description, bedrooms, stay details and deposits
  - amenity, feature and activity pickers with icons (`src/components/stay/amenity-catalog.tsx`)
  - contact box, fees, and a "Show on booking site" switch
- **Short-Term → Booking Site** (formerly Listings) lists the short-term units. The listing form and its new/edit pages are gone, and old `/st/listings/:id` links open the unit's tab.
- Checked: 8 tests in `tests/integration/booking-page.test.ts`. Not yet looked at in a browser. The guest pages and pricing are unchanged until steps 2–4.

### In-app notifications (2026-12-08)
- Migrations `20261208155900_staff_notice_kinds` and `20261208160000_notifications`; `src/server/notify-staff.ts` (staff and tenant notices), `src/server/notices-job.ts` (hourly `notices` job), `src/server/inbox.ts`, copies in `src/lib/mail/index.ts`; the staff bell and `/notifications`, My Account → Notifications, portal → Notifications, and the trip page (D-084). Checked: 14 tests in `tests/integration/notifications.test.ts` (with the copies switched off, 4 fail); `staff-notices.test.ts` now opts in to the emails it tests. Production build passes. Not yet looked at in a browser.

### Keep an unpaid hold (2026-12-08)
- `keepReservationHold` in `src/server/st/reservations.ts`, the Keep this hold button on the reservation page (D-083). Checked: 4 tests in `tests/integration/release-unpaid.test.ts`.

### Calendar occupancy (2026-12-08)
- `src/server/st/calendar.ts`, the Calendar page, `src/server/st/reports.ts` (D-082). Checked: 1 test in `tests/integration/dual-mode.test.ts` (guest, lease, owner, maintenance and preparation nights).

### Units that are both leased and booked nightly (2026-12-08)
- Migration `20261208150000_dual_mode_units`, `src/server/lt/lease-calendar.ts` (lease blocks), lease lifecycle hooks in `src/server/lt/leases.ts`, the unit-type query audit, calendar lease bars, the Seasons panel on the unit page. Checked: 13 tests in `tests/integration/dual-mode.test.ts`; with the lease blocks switched off, 8 of them fail.

### Lease end dates (2026-12-08)
- Migration `20261208140000_lease_month_to_month`, `src/server/lt/invoice-engine.ts`, `src/server/lt/leases.ts`, lease forms and displays. Checked: 7 tests in `tests/integration/long-term.test.ts`; undoing either billing change makes the rolling-lease test fail. Existing tests that relied on "no end date" now use a far-off end date (2099-12-31), and the lease browser test fills the end date.

### Short-term units from the UI (2026-12-08)
- `src/server/portfolio.ts`, the unit form, units table and unit page, New Listing empty state. Checked: 7 tests in `tests/integration/long-term.test.ts` (the two guard tests fail with the guard switched off).

### Railway (2026-12-08)
- `railway.json`, `docs/DEPLOY-RAILWAY.md`, `prisma/setup.ts`, `docker/start.sh` (`RUN_SETUP`), `docker/scheduler.mjs` (adds `stays`). Checked: built the production image and started it on an empty database with `RUN_SETUP=true`: migrations ran, the owner link was printed, accepting it signed in as the owner, Admin → Email and the guest site opened, health was ok, and all six scheduled jobs answered 200. Not yet tried on Railway itself.

### Email setup (2026-12-08)
- `src/lib/mail/index.ts` (Resend driver, reply-to, hold/send/discard), `src/server/email-admin.ts`, Admin → Email, migrations `20261208130000_email_outbox` and `20261208130100_outbox_reminder_key`. Checked: `tests/integration/email-outbox.test.ts` (6). The Resend driver hasn't been tried against the real service (no API key yet).

### Staff emails (2026-12-08)
- `src/server/notify-staff.ts`, hooks in `src/server/stay/site.ts` and `src/server/portal/data.ts`, My Account → Notifications, migration `20261208120000_staff_notices`. Checked: `tests/integration/staff-notices.test.ts` (4).

### Co-tenants (2026-12-08)
- Rent reminders to everyone on the lease (`src/server/lt/reminders.ts`). Checked: `tests/integration/co-tenant-reminders.test.ts` (2).

### Unpaid short-term holds (2026-12-08)
- `releaseUnpaidStays` in `src/server/st/booking.ts` (run by the `stays` job), listing setting, migration `20261208110000_release_unpaid_stays`. See D-074.
- Checked: 4 integration tests (`tests/integration/release-unpaid.test.ts`).

### Late fees (2026-12-08)
- `src/server/lt/late-fees.ts`, job `lateFees` (hourly in `docker/scheduler.mjs`), migration `20261208100000_late_fees`; settings on Payments, per lease on the lease overview, Waive on the invoice. See D-073.
- Checked: 8 integration tests (`tests/integration/late-fees.test.ts`). `npm test`: 250 passed.
- Known: the full e2e suite now logs in as owner more than the 10-per-15-minutes login limit allows, so the last phone tests can be throttled in one run; run `--project=phone` separately, or move the tests to saved sessions (planned).

### Agreement files (2026-12-08)
- Admin → Agreements (`/admin/agreements`), `src/server/agreements.ts`, migration `20261208090000_agreement_files`. Leases get the property's long-term file as a shared document; stays get the short-term file on their agreement (guest download at `/stay/trips/[token]/agreement/file`). See D-072.
- Checked: 11 integration tests (`tests/integration/agreement-files.test.ts`), e2e `tests/e2e/agreements.spec.ts`, and a browser run of a guest booking with an attached file (opened, consent wording, then cancelled).

### Income statement export (2026-12-08)
- `/api/reports/income-statement?year=&property=`, buttons on both Reports pages. `src/server/reports/income-statement.ts`. See D-070.
- Tests: `tests/integration/income-statement.test.ts` (3: rent vs late fee split, stay split with taxes out of income, manager isolation and staff refused, workbook layout and totals). Downloaded from the dev server as owner, manager and staff (refused); all 127 formulas recomputed independently and matched their stored values. `npm test`: 231 passed.

### Phase 3, slice 4: Today and reports (2026-12-08)
- Today (`/st`) replaces the Phase 1 placeholder; Reports (`/st/reports`) with CSV (`/api/reports/short-term`); nav entry. See D-069. (`src/server/st/dashboard.ts`, `reports.ts`.)
- Tests: `tests/integration/st-reports.test.ts` (6: nights inside the period, revenue spread, go-live date, closed nights, cancelled stays, payments by day, CSV, manager isolation for reports and Today); `tests/e2e/st-dashboard.spec.ts` (Today on desktop and phone, reports filters and CSV, staff refused). `npm test`: 228 passed. Checked in the browser as owner, staff and the Maple-only manager.

### Phase 3, slice 3: agreements, deposits, cleaning tasks (2026-12-08)
- Agreements (D-065): made for each confirmed stay; guest reads and signs on `/stay/trips/<token>/agreement`; staff list (Not signed, Signed, Void), detail with the exact text and signature evidence, re-issue, and the wording editor. Deposits (D-066): received, then returned, partly kept or kept, on the reservation page; status on the guest's trip page. Tasks (D-067): turnover clean per confirmed stay; Tasks list (Open, Today, Overdue, Mine, Done), new task, task page with checklist, start, take, done with notes, cancel, reopen. Reservation page: Agreement, Security deposit and Tasks sections; "Needs attention" also flags unsigned agreements and deposits. Nav: Tasks, Agreements. (Migration `20261208070000_st_agreements_tasks`, `src/server/st/stay-ops.ts`, `tasks.ts`.)
- Tests: `tests/integration/stay-ops.test.ts` (13: what confirm/decline/cancel bring, signing with evidence and the database guards, re-issue, wording rights, deposit outcomes and guards, task checklist and status, assignee and unit rules, manager isolation, the sweep running twice). `npm test`: 222 passed. Typecheck and lint clean.
- Browser checks (2026-12-08, on the owner's dev server): `tests/e2e/stay-ops.spec.ts`: guest books, reads and signs (consent required), staff see the signature, mark the deposit received, tick a checklist step, mark the clean done, cancel the stay and return the deposit; owner pages open; Tasks fits a phone. Found and fixed: a checklist tick only showed after the server answered (now shown at once, undone if the save fails). Full browser suite: 33 passed. The `stays` job was run once on the dev database, so the demo stays have their agreements and cleans.

### Phase 3, slice 2: reservations and the guest site (2026-12-08)
- Staff: Reservations (stat tiles; Upcoming, Needs attention, Requests, Checked in, Past, Cancelled, All), New reservation with a live price, reservation detail (accept, decline, check in/out, no-show, cancel with reason; charges; record and void payments; messages; staff note; trip link), Guests (list and profile with edit), Messages (inbox and thread). Calendar bars show the guest's name, link to the stay, and requests look lighter. Check-in/out times now show as 4:00 PM. (Migration `20261208060000_st_reservations`, `src/server/st/booking.ts`, `reservations.ts`, `guests.ts`.)
- Guest site `/stay`: home, listing page with a 3-month availability calendar and guest counts, checkout (price held 30 minutes, details, accept rules), trip page (status, address once confirmed, charges, pay link and due time, messages, host contact), Find my trip. Neutral paper look with serif headings (D-026). (`src/server/stay/site.ts`, `src/app/stay/`, `src/components/stay/`.)
- Seed: two demo stays on Ridge Road Cabin, one confirmed with a part payment and two messages, one request.
- Tests: `tests/integration/reservations.test.ts` (17: checkout, replay, expiry, 12 simultaneous checkouts give one booking, trip page, messages, find trip, payments and database guards, cancel, accept/decline, check in/out, staff isolation, the scheduled job). `npm test`: 209 passed. `tests/e2e/guest.spec.ts`: a guest books and messages, staff reply, record a payment and cancel, the guest sees it; Find my trip; guest pages at phone width; bad links. `npm run test:e2e`: 29 passed. Pages checked as owner, staff and the Maple-only manager (who sees none of the cabin's stays).
- Deferred: see D-064.

### Phase 3, slice 1: listings, rates, calendar (2026-12-08)
- Listings: list with stat tiles and Needs attention/Published/Unpublished views; new and edit pages; detail page with readiness, booking rules, rate plans, fees and taxes (add, edit, remove), upcoming holds, publish/pause/move to draft/archive, and a price check. Rates: rate plans list, new/edit/detail with seasons (add, edit, remove), turn on/off, make default; cancellation policies. Calendar: month grid per unit with stays and holds as bars (select one for details and Release), previous/next month, legend, occupancy; Block Nights form; upcoming holds with Release. Nav: Calendar, Listings, Rates. (`src/lib/stays/`, `src/server/st/`, `src/app/(staff)/st/`, `src/components/st/`, migration `20261208050000_st_listings_calendar`.)
- Seed: a Moderate cancellation policy; a listing on each short-term unit (Ridge Road Cabin published with a Standard plan, a summer season and a cleaning fee; the cottages as drafts); one owner hold. Runs once, also on an existing demo database.
- Fixed: at desktop width the calendar grid could push the whole page sideways; the content area now shrinks and the grid scrolls inside its own box.
- Tests: `tests/unit/pricing.test.ts` (seasons, priorities, discounts, fees, taxes, stay limits) and `tests/integration/stays.test.ts` (listings, rates, price check, database checks, manager isolation; holds: overlap refused, back-to-back allowed, release; the database alone refuses overlaps; 20 simultaneous holds give one success; month view scope; view-only staff). `npm test`: 192 passed. `tests/e2e/stays.spec.ts`: edit a listing, check a price, add and remove a season, block nights, overlap refused, release; calendar at phone width with no sideways page scroll; Maple-only manager sees no short-term units. `npm run test:e2e`: 24 passed.
- Next, after the owner's go-ahead: quotes and reservations, then the guest side (second stop).

### Phase 2: tenant portal (2026-12-08)
- Staff: Tenant portal panel on the tenant page (status, last sign-in; Send Portal Invite, Resend, Turn Off Access); tenant proof shown on the payment page next to Confirm and Reject.
- Tenant (`/portal`, phone-first): sign in, forgot password, set password from the invite or reset link; Home (amount due, Pay Online if a pay link is set, I Made a Payment, waiting-for-review note, open repair requests); Billing (invoices, payments, rejected reasons) and invoice page; Lease; Repairs (list, Request a Repair with photos, request page); Documents (open and download). (`src/lib/auth/tenant-session.ts`, `src/server/portal/`, `src/app/portal/`, `src/components/portal/sheets.tsx`, `src/proxy.ts`, migration `20261208040000_tenant_portal`.)
- Tests: `tests/integration/portal.test.ts` (invite, set password, sign in; links work once; staff and tenant sessions never stand in for each other; reset; a tenant sees only their own lease, invoices, payments, requests and shared documents, by service and by download URL; reported payment pending with proof, then confirmed by staff; repair request with a photo and no staff fields; turning access off signs out). `npm test`: 169 passed. `tests/e2e/portal.spec.ts`: staff invite, tenant sets a password, reports a payment with proof, requests a repair, opens Documents, signs out and back in on a phone with no sideways scrolling on any portal page; staff see the request. `npm run test:e2e`: 20 passed.

### Phase 2: dashboard and reports (2026-12-08)
- `/lt` overview (stat cards, Needs Attention, Recent Activity; respects the property switcher) and `/lt/reports` Income and Expenses (period links, custom dates, property filter, by property, by Schedule E line, by month) with a CSV download. Reports nav item. (`src/server/lt/dashboard.ts`, `src/app/(staff)/lt/page.tsx`, `src/app/(staff)/lt/reports/page.tsx`, `src/app/api/reports/income-expenses/route.ts`.)
- Tests: `tests/integration/dashboard.test.ts` (owner vs manager A numbers, property filter, voided expenses excluded, report totals by property/line/month, out-of-scope property ignored, periods, CSV format and sign-in). `npm test`: 160 passed. `tests/e2e/dashboard.spec.ts`: dashboard to reports, period switch, CSV download, no sideways scroll at phone width.

### Phase 2: expenses (2026-12-08)
- Expenses page (Record Expense with optional receipt, edit, void; filters for status, category, property; totals for this month, year to date and the current filter) and a Recurring Bills tab (add, edit, pause, resume, end). Schedule E categories with a Categories sheet. Hourly `expenses` job (cron endpoint + `docker/scheduler.mjs`). Seed adds two expenses and a monthly insurance bill on the first property. (`src/lib/expenses/recurrence.ts`, `src/server/lt/expenses.ts`, `src/components/lt/expense-sheets.tsx`, `src/components/lt/expenses-table.tsx`, `src/app/(staff)/lt/expenses/`, migration `20261208030000_expenses`.)
- Tests: `tests/unit/recurrence.test.ts` (month-end anchoring, weeks/quarters/years, end date, catch-up cap, resume index) and `tests/integration/expenses.test.ts` (Schedule E presets, category rules, receipt upload, bad input refused, DB trigger blocks amount changes and deletes, void drops from totals, property isolation, recurring: immediate catch-up, once per date across job runs, edits, pause/resume/end, isolation). `npm test`: 154 passed. `tests/e2e/expenses.spec.ts`: record with receipt, open the receipt, void.

### Phase 2: documents (2026-12-08)
- Documents tab on tenants, leases and properties; Photos and files on maintenance tickets: upload sheet (type, name, share with tenant), open, download, edit, delete. Access-checked downloads at `/api/files/[id]`. (`src/server/files.ts`, `src/server/lt/documents.ts`, `src/components/lt/documents-panel.tsx`, `src/app/api/files/[id]/route.ts`, migration `20261208020000_documents`; server-action upload limit 11 MB in `next.config.ts`.)
- Tests: `tests/integration/documents.test.ts` (type checked from content, fake/empty/oversized files refused, lists per owner, download headers, property and ticket documents can't be shared, manager A gets 404 for Property B files by service and by URL, signed-out 401, delete removes the stored bytes). `npm test`: 136 passed. `tests/e2e/documents.spec.ts`: upload a PDF to a lease, open it, delete it (then 404).

### Phase 2: maintenance (2026-12-08)
- Tickets list (open by default; filters: status, priority, assigned to me / unassigned, property; totals), New Ticket sheet (property, unit or common area, block unit), ticket page (Start, Resolve with notes and cost, Cancel, Assign, Edit, Delete). Nav: Long-Term → Maintenance. (`src/server/lt/maintenance.ts`, `src/app/(staff)/lt/maintenance/`, `src/components/lt/maintenance-sheets.tsx`, `tickets-table.tsx`, migration `20261208010000_maintenance`.)
- Seed: two demo tickets.
- Tests: `tests/integration/maintenance.test.ts` (status flow, unit blocked until the last blocking ticket closes, keep blocked, delete frees the unit, input checks, assignment rules, priority sort, isolation for Property B, staff without properties). `npm test`: 130 passed. `tests/e2e/maintenance.spec.ts`: manager reports, starts and resolves a ticket; phone list.

### Phase 2, slice 2: what was built (2026-12-07)
| Area | Where |
|---|---|
| Schema: payments (lease, payer, method, check number, status, source), allocations to invoices, reminder log, receipt prefix and reminder settings on the company; database guards (D-043) | `prisma/schema.prisma`, `prisma/migrations/20261207200000_payments` |
| Allocation (chosen invoice first, then oldest) and reminder timing (pure, unit tested) | `src/lib/payments/allocate.ts` |
| Services: record, confirm/reject (tenant reports), void, lists with totals, receipt; reminders (daily job, Send Reminder, history, settings) | `src/server/lt/payments.ts`, `src/server/lt/reminders.ts`, reminder email in `src/lib/mail/templates.ts` |
| Job `reminders` (hourly; sends from 8 a.m.; each reminder once) | `src/server/jobs.ts`, `docker/scheduler.mjs`, `POST /api/cron/reminders` |
| Screens: Payments list (totals, filters, reminder settings), payment page / printable receipt (confirm, reject, void), lease Payments tab and Record Payment button, invoice page Payments + Reminders panels with Record Payment and Send Reminder | `src/app/(staff)/lt/payments/`, `src/app/(staff)/lt/leases/[id]/`, `src/components/lt/payment-sheets.tsx`, `payments-table.tsx` |
| Seed: one or two demo payments (runs once, also on an existing demo database) | `prisma/seed.ts` |

### Verification, slice 2 (2026-12-07)
- `npm run typecheck`, `npx eslint .`, `next build`: clean.
- `npm test`: **121 passed** (12 files). New: `tests/unit/allocate.test.ts` (allocation order, totals always match, no overpay; reminder days across month ends) and `tests/integration/payments.test.ts` (paid / partial / oldest-first; refuses overpayment, future dates, payers not on the lease; two simultaneous payments can't overpay; void reopens invoices; tenant reports count only once confirmed; database refuses edits and deletes of payments and allocations, backward status moves, paid amounts that drift, allocations to another lease; manager limited to Property A can't see or change Property B payments or send its reminders; reminders off by default, sent once, from 8 a.m., Send Reminder once a day, needs an email; only settings managers change reminder settings).
- Pages render for the owner (payments list with filters, receipt, lease Payments tab, invoice page with Record Payment / Send Reminder); the Maple-only manager gets 404 on Cedar Lane's lease payments.
- `npm run test:e2e`: 11 passed, run twice in a row: the lease flow now also records a check payment from the invoice (live split preview), checks the invoice shows Paid, opens the receipt, voids the payment and checks the invoice is open again; a phone test opens a receipt from the payments list.

### Known gaps after slice 2
- Tenant-reported payments with proof uploads: built in the service, screens arrive with the tenant portal (slice 3).
- Automatic late fees (D-049): waiting for the owner's rule. Manual late fees work today.
- Reminders go to the primary tenant only (D-047 proposal).
- QuickBooks-ready CSV export of payments: Phase 4 (Exports).

---

### Phase 2, slice 1: what was built (2026-12-07)
| Area | Where |
|---|---|
| Schema: tenants, leases (co-tenants, occupants, renewals), deposit settlements, invoices, lines, adjustments, unit asking-rent history, counters; database guards (D-035) | `prisma/schema.prisma`, `prisma/migrations/20261207*` |
| Calendar dates, money in cents, rent schedule with proration (pure, unit tested) | `src/lib/dates.ts`, `src/lib/money.ts`, `src/lib/leases/schedule.ts` |
| Services: properties/units/rates, tenants, leases (create, co-tenant, edit, renew, move out, move unit, deposit), invoices (generate, list, adjust, void, one-off) | `src/server/portfolio.ts`, `src/server/lt/` |
| Daily job `invoices`: expire ended leases, create rent invoices (idempotent) | `src/server/jobs.ts`, `docker/scheduler.mjs`, `POST /api/cron/invoices` |
| Screens: Properties list + workspace (Overview, Units, Leases); Unit workspace (Overview, Rates, Lease History); Leases list (stat cards, detail sheet) + workspace (Overview, Invoices); Invoice page (adjust, void, copy pay link, print); Invoices collection queue; Tenants list (detail sheet) + workspace (Overview, Leases) | `src/app/(staff)/lt/`, `src/components/lt/` |
| Seed: asking rents, 4 tenants, 2 leases (co-tenants; prorated month-to-month) and their invoices | `prisma/seed.ts` (also added once to an existing demo database) |

### Verification, slice 1 (2026-12-07)
- `npm run typecheck`, `npx eslint .`, `next build`: clean.
- `npm test`: **97 passed**. New: `tests/unit/schedule.test.ts` (proration, due-day clamps, arrears, weekly/quarterly/yearly) and `tests/integration/long-term.test.ts` (invoice generation; running the generator twice creates nothing; co-tenants and capacity; one active lease per tenant; the database rejects edits/deletes of money rows and totals that don't add up; adjust/void rules; one-off invoices; renew; move-out voids future invoices; deposit settlement; expiry job; isolation: a manager limited to Property A gets NotFound for Property B's leases, tenants and invoices in lists, pages and actions).
- Every new page renders (HTTP 200) for the owner on the dev server; the Maple-only manager gets 404 on Cedar Lane's property and lease pages.
- `npm run test:e2e`: 7 passed, including `tests/e2e/leases.spec.ts` (assign tenant in the sheet → lease + invoices → adjust an invoice → move out).
- Dev-database note: an early version of that e2e test clicked the sidebar "Invoices" link and so moved out the seeded Cedar Lane lease and added a $50 test charge to one of its invoices. The app behaved correctly and the test is fixed, but money rows are append-only, so that dev data stays. A fresh `docker compose` start, or a dev-database reset (only with the owner's OK), restores the demo.

### Known gaps after slice 1 (planned)
- Tenant portal, invites and documents: slice 3. Maintenance, inspections, expenses, reports and the full `/lt` dashboard follow.

---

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
- **Railway:** follow [`docs/DEPLOY-RAILWAY.md`](DEPLOY-RAILWAY.md). In short: Postgres + the Dockerfile (`railway.json`), the variables listed there, `MAIL_DRIVER=resend`, a volume or S3 for files, `ENABLE_SCHEDULER=true`, and `RUN_SETUP=true` on the first deploy for the owner's sign-in link. Never set `RUN_SEED` in production.

### Verification (2026-12-06)
- `npm run typecheck` and `npx eslint .`: clean.
- `npm test`: **64 passed** (23 unit, 41 integration against a separate `rentals_test` database).
  - `tests/integration/property-isolation.test.ts` (brief §8.3): a Manager restricted to Property A gets 404 for Property B **by URL** (page loader), **by API** (GET and PATCH route handlers), only A in **list endpoints** (data layer, `/api/properties`, `/api/units`), and NotFound from **data functions / server actions**; direct `scopedDb` writes to B fail; unscoped models are refused. A mutation check (scope rule weakened) makes 7 of these tests fail, so they do detect leaks.
  - `auth.test.ts`: login, uniform errors, rate limit, lockout, open-redirect guard, disabled users lose sessions, reset link single-use/expiry, invite → accept, cron secret.
  - `admin.test.ts`: role escalation rules, owner rules, property-grant limits, roles CRUD + audit rows.
- `npm run test:e2e` (Playwright): 6 passed on the dev server (desktop + phone), and 5 passed against the **Docker production build started from empty volumes** (migrations + seed ran on start).
- Reference folders were only read, never modified.

### Known gaps (planned)
- Notifications bell is a placeholder ("You're all caught up"); staff are told about new things by email instead (D-076).
- Property switcher lists every accessible property; filtering it by the current module's unit type comes with the Phase 2/3 list pages that use it.
- Company settings and Exports pages: Phase 4 (launcher text already lists them).

### Still open (not blocking)
- Sample of the owner's Excel model when it exists (Phase 4, to check export columns).
- D-028 (one role per user) is a proposal: say if several roles per user are wanted.
- Late fee rule (D-049): how many grace days, flat amount or percent, charged once or daily, any cap. Same rule for PA and NJ properties?
- Reminders (D-047): turn them on when ready; should co-tenants get them too?

### Next: Phase 2 (Long-Term)
Properties and units workspaces, leases, tenants + tenant portal (`/portal`, own session), invoices, manual payments with payment links, reminders by email, maintenance, inspections, expenses, reports, ported from OpenKOS.
