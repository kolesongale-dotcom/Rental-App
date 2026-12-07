# Data model proposal (Phase 0)

PostgreSQL + Prisma. Conventions:
- IDs: `cuid2` text. Every business table has `companyId` (single company now, multi-company later) and `createdAt/updatedAt`.
- **Money:** `Int` cents (`amountCents`), USD only; percentages as integer **basis points** (`bps`, 1000 = 10%). 32-bit Int max ≈ $21.4M per value, which is enough; totals summed in `BigInt` in SQL reports.
- **Timestamps:** `timestamptz`, stored UTC, shown in `Company.timeZone`.
- **Calendar dates** (lease dates, stay nights, due dates, blocks): Postgres `date` (no time zone), half-open `[start, end)` for stays and blocks. This is deliberate: a night is a calendar date at the property, not an instant.
- **Soft delete** (`deletedAt`) on Property, Unit, Tenant, Lease, Guest, Listing. Historical money records are never deleted (FK `onDelete: Restrict`), following OpenKOS's FK strategy table.
- **Append-only money:** Invoice, InvoiceLine, Payment, PaymentAllocation, Reservation money lines, Refund: no UPDATE of amounts. Corrections are new rows (`InvoiceAdjustment`, void records). Enforced in code and by a DB trigger that rejects updates to amount columns.
- Raw SQL migrations for: `btree_gist` extension, exclusion constraints, append-only triggers, partial unique indexes.

## 1. Tenancy, identity, access
```
Company        id, name, legalName, address*, phone, email, timeZone ('America/Chicago' etc.), logoFileId,
               guestSiteName, guestSiteHue (Openfront --stay-brand-hue), invoicePrefix, leasePrefix
User           id, email (unique, citext), name, phone, passwordHash (argon2id), status (invited|active|disabled),
               lastLoginAt, failedLoginCount, lockedUntil
Session        id (hashed token), userId, kind (staff), expiresAt, ip, userAgent
Invitation     id, companyId, email, roleId, propertyIds[], tokenHash, expiresAt, acceptedAt, invitedById
PasswordReset  id, userId|tenantAccountId|guestAccountId, tokenHash, expiresAt, usedAt
Role           id, companyId, key (owner|admin|manager|staff|custom-*), name, description, color, isSystem
RolePermission roleId, permission (string from catalog)
Membership     id, companyId, userId, roleId          (unique companyId+userId)
PropertyAccess membershipId, propertyId                (empty set = all properties, if role has `properties.all`)
```
Portal identities are **separate tables and sessions** (brief §8.4):
```
TenantAccount  id, tenantId (1:1), email, passwordHash, status, invitedAt, activatedAt   → session cookie `rp_tenant`
GuestAccount   id, guestId (1:1), email, passwordHash (optional; token links work without it) → cookie `rp_guest`
```
Staff cookie `rp_staff`. Each cookie path-scoped (`/`, `/portal`, `/stay`) and checked by its own middleware; a staff session never authorizes portal routes and vice versa.

### Permission catalog (merged OpenKOS + Openfront)
Format `area.action`. System roles: **Owner** (all, cannot be removed), **Admin** (all except billing of company deletion/owner transfer), **Manager** (all operational create/update in assigned properties, no users/roles/settings), **Staff** (read-mostly: view + create maintenance/tasks/messages, no money changes). Custom roles allowed (OpenKOS clone).
- Shell/admin: `users.view|invite|update|disable`, `roles.manage`, `settings.manage`, `exports.run`, `exports.mapping`, `audit.view`, `properties.all`
- Shared: `properties.view|create|update|delete`, `units.view|create|update|delete`
- LT: `lt.dashboard.view`, `leases.view|create|update|renew|move_out|delete`, `tenants.view|create|update|delete|invite`, `invoices.view|adjust|void`, `payments.view|create|verify|void`, `reminders.send`, `maintenance.view|create|update|assign|delete`, `inspections.view|create|update|complete`, `inspection_templates.manage`, `expenses.view|create|update|void`, `lt.reports.view`
- ST: `st.today.view`, `listings.view|manage`, `calendar.view|manage`, `rates.view|manage`, `reservations.view|manage`, `guests.view|manage`, `messages.view|manage`, `tasks.view|manage`, `st.payments.view|manage`, `channels.view|manage`, `st.reports.view`
- Launcher card visible if the user has any `lt.*`-area view permission (LT), any ST view (ST), or any admin permission (Admin).

**Enforcement:** one `authorize(ctx, permission, { propertyId })` helper used by every server action, route handler and loader; list queries go through `scopedWhere(ctx)` that injects `propertyId IN (accessible)` (Prisma client extension so a missing filter fails closed). Tests prove property-A users cannot read/change property-B records by URL, server action, API, or list endpoint.

## 2. Portfolio (shared)
```
Property    id, companyId, name, slug, type (single_family|duplex|multifamily|condo|townhouse|other),
            address1, address2, city, state (2-letter), zip, timeZone?, status (active|inactive|archived),
            notes, deletedAt
Unit        id, propertyId, name ("Unit A", "Main house"), slug, kind (long_term|short_term), status
            (available|occupied|maintenance|unavailable) [LT only], capacity (max occupants / max guests),
            bedrooms, bathroomsHalfUnits, squareFeet, floorLabel, isWholeProperty, deletedAt
UnitRate    id, unitId, amountCents, interval (month|week|day|year), effectiveFrom, effectiveTo   [LT asking rent]
Amenity     id, companyId, name, icon, scope (property|unit|both);  PropertyAmenity, UnitAmenity
File        id, companyId, storageKey, filename, mimeType, size, sha256, uploadedById, ownerType, ownerId,
            visibility (staff|tenant|guest)  → served only through /api/files/[id] with checks
Media       id, fileId, ownerType (property|unit|listing), ownerId, position, caption, alt
```
A property can hold LT and ST units at once; the module shows units of its kind. OpenKOS's "whole-property lease" maps to a lease on a `Unit` with `isWholeProperty=true` (simpler than OpenKOS's nullable unit target; see DECISIONS D-005).

## 3. Long-Term
```
Tenant           id, companyId, firstName, lastName, email, phone (E.164), dateOfBirth?, emergencyContact*, notes, deletedAt
Lease            id, companyId, propertyId, unitId, reference (prefix+seq, unique), primaryTenantId,
                 startDate, endDate?, rentCents, billingInterval (month|week|day|year), billingCount,
                 billingStrategy (advance|arrears), dueDay, depositCents, status (active|expired|terminated|renewed),
                 previousLeaseId, terminationDate, moveOutReason, lateFeeRuleId?, notes
LeaseTenant      leaseId, tenantId, isPrimary, joinedAt, leftAt          (unique leaseId+tenantId)
Occupant         id, leaseId, name, relationship, dateOfBirth?           (non-signing household members)
LeaseUnitHistory id, leaseId, fromUnitId, toUnitId, reason, effectiveDate
DepositSettlement id, leaseId, heldCents, refundCents, settledAt, statementSentAt; DepositDeduction id, settlementId, description, amountCents
Invoice          id, companyId, leaseId, number (unique), periodStart, periodEnd, issueDate, dueDate,
                 status (pending|partial|paid|overdue|void), totalCents*, paidCents*, voidedAt, voidReason
                 UNIQUE (leaseId, periodStart) WHERE kind='rent'  ← idempotent generation (OpenKOS)
InvoiceLine      id, invoiceId, kind (rent|late_fee|utility|other), description, amountCents, accountKey
InvoiceAdjustment id, invoiceId, amountCents (+/-), reason, createdById      ← corrections, never edits
LateFeeRule      id, companyId, propertyId?, graceDays, flatCents, percentBps, maxCents, chargeOnce|daily
LateFeeCharge    id, invoiceId, ruleId, chargeDate  UNIQUE(invoiceId, ruleId, chargeDate)  ← idempotent
Payment          id, companyId, tenantId, leaseId, receivedOn, amountCents, method (cash|check|ach|zelle|venmo|money_order|other),
                 checkNumber, reference, status (pending|confirmed|rejected|void), proofFileIds, recordedById, confirmedById, voidReason
PaymentAllocation paymentId, invoiceId, amountCents      (sum ≤ payment; per invoice ≤ outstanding)
ReminderLog      leaseId, invoiceId, type (upcoming|due_today|overdue), overdueDays, sentAt  UNIQUE(...) (OpenKOS dedup key)
MaintenanceTicket id, companyId, propertyId, unitId?, leaseId?, reference, title, description, priority, status,
                 assigneeId, reportedByTenantId?, blocksUnit, resolvedAt; photos via Media/File
Inspection(Template/TemplateItem/Inspection/InspectionItem) as OpenKOS: type move_in|move_out|routine, condition good|fair|damaged|n_a, photos
Document         id, companyId, ownerType (tenant|lease|property), ownerId, type, fileId, sharedWithTenant
ExpenseCategory  id, companyId, name, scheduleELine?, accountKey
Expense          id, companyId, propertyId?, unitId?, categoryId, vendor, incurredOn, amountCents, memo, receiptFileId,
                 status (active|voided), recurringExpenseId?
RecurringExpense id, ..., interval, nextRunOn, status (active|paused)
```
`Invoice.totalCents` and `paidCents` are **derived caches** recomputed from lines + adjustments and confirmed allocations inside the same transaction (OpenKOS `recalculateStatus`). A reconciliation test asserts the caches always equal the sums.

## 4. Short-Term
```
Listing          id, companyId, unitId, title, slug, subtitle, description, status (draft|published|paused|archived),
                 bookingMode (instant|request), currency 'USD', baseNightlyCents, securityDepositCents, minStay, maxStay,
                 advanceNoticeHours, bookingWindowDays, checkInTime, checkOutTime, houseRules (text[]), isSample
RatePlan         id, listingId, name, baseNightlyCents, minStay, maxStay, advanceNoticeHours, bookingWindowDays,
                 weeklyDiscountBps, monthlyDiscountBps, isDefault, cancellationPolicyId
SeasonalRate     id, ratePlanId, name, startDate, endDate, nightlyCents?, adjustmentBps?, minStay, priority, isActive
Fee              id, listingId, name, feeType (cleaning|pet|extra_guest|other), calc (fixed|per_night|per_guest|percentage),
                 amountCents, percentBps, taxable, required, isActive
TaxRule          id, listingId|propertyId, name, jurisdiction, registrationNo, rateBps, inclusive, isActive
CancellationPolicy id, companyId, name, version, type (flexible|moderate|strict|custom), summary, fullTerms, freeCancelHours, rules (json)
Guest            id, companyId, firstName, lastName, email, phone, verificationStatus, notes
Quote            id, listingId, ratePlanId, tokenHash, status (active|consumed|expired|cancelled), checkIn, checkOut,
                 adults, children, infants, pets, snapshot (json), lodgingCents, feeCents, taxCents, depositCents, totalCents, expiresAt
Reservation      id, companyId, listingId, unitId, guestId, quoteId?, confirmationCode (unique), source (direct|operator|airbnb|vrbo|booking_com|other),
                 status (inquiry|pending|confirmed|in_stay|completed|cancelled|no_show), paymentStatus, checkIn (date), checkOut (date),
                 adults, children, infants, pets, money totals (cents), bookingSnapshot (json, immutable), tripTokenHash, guestNotes, internalNotes
ReservationLine  id, reservationId, kind (night|fee|tax|discount|deposit), date?, description, amountCents, accountKey
ReservationAmendment id, reservationId, before (json), after (json), deltaCents, reason, createdById
StayAgreement    id, reservationId, policyId, number, tokenHash, status (pending|signed|void), termsSnapshot, signerName, signedAt, evidence (json)
SecurityDeposit  id, reservationId, amountCents, status (expected|received|released|partially_kept|kept), heldOn, releasedOn
StayPayment      id, reservationId, receivedOn, amountCents, method, reference, status; StayRefund id, reservationId, amountCents, reason, status
PropertyTask     id, propertyId, unitId, reservationId?, type (turnover_clean|inspection|maintenance|other), title, status
                 (open|in_progress|done|cancelled), priority, dueAt, assigneeId, checklist (json), completionNotes, idempotencyKey (unique)
Conversation     id, reservationId?, guestId, subject, status, guestTokenHash, lastMessageAt;  Message id, conversationId, direction, senderType, body, attachments, sentAt, readAt
```
### Calendar and the no-double-booking rule (brief §8.1)
```
CalendarBlock    id, companyId, unitId, startDate date, endDate date, nights daterange GENERATED ALWAYS AS (daterange(startDate, endDate, '[)')) STORED,
                 reason (reservation|quote_hold|owner_block|preparation|maintenance|channel_import),
                 status (active|released|expired), holdClass (exclusive|external), reservationId?, channelFeedId?,
                 externalUid?, summary, notes
CREATE EXTENSION btree_gist;
ALTER TABLE "CalendarBlock" ADD CONSTRAINT calendar_block_no_overlap
  EXCLUDE USING gist ("unitId" WITH =, nights WITH &&) WHERE (status = 'active' AND "holdClass" = 'exclusive');
```
- Every reservation (direct or operator), quote hold at checkout, owner block, prep and maintenance block is an **exclusive** hold. Postgres refuses two overlapping active exclusive holds on the same unit, even under concurrent requests. Booking code also runs in a transaction with `SELECT … FOR UPDATE` on the unit (Openfront pattern) and maps the constraint error (`23P01`) to "Those dates were just taken".
- **Channel imports are `external` holds**: they block availability for search, quotes and our export, and a new exclusive hold that overlaps one is rejected in code under the same lock. They are not in the DB constraint, because an Airbnb booking that collides with a direct booking (both made before the 15-minute sync) is a real-world fact we must **record and flag**, not refuse to import. See DECISIONS D-006 and risks R-2.
- Concurrency test: N parallel bookings for the same nights → exactly one succeeds.

### Channels (iCal)
```
ChannelFeed      id, companyId, unitId, provider (airbnb|vrbo|booking_com|other), importUrl (encrypted), status (active|paused|error),
                 lastFetchedAt, lastSuccessAt, lastError, lastChecksum, consecutiveFailures
ChannelSyncRun   id, feedId, startedAt, finishedAt, result (ok|unchanged|error), added, updated, released, conflicts, error
UnitCalendarExport unitId (unique), tokenHash, createdAt, rotatedAt     → /api/ical/[unitId]/[token].ics
```
Import rules: parse UID/DTSTART/DTEND/STATUS/SUMMARY; skip events whose UID ends with our export domain (**echo guard 1**); upsert by (feedId, externalUid); `CANCELLED` or missing from a successful full fetch → release; unchanged checksum → no-op; overlap with an exclusive hold → keep both, mark `conflict` on the run and notify staff, unless the imported event exactly matches the dates of one of our own holds that we export to that same provider (**echo guard 2**, recorded as `echo`, no alert). Export (one feed per unit, as the brief asks): all active exclusive and external holds, `SUMMARY:Not available`, no guest data, UIDs `<blockId>@<host>`. With a single feed, Airbnb's own bookings are also sent back to Airbnb. That is harmless (those dates are already closed there), and the two echo guards stop them from returning to us as new blocks. Per-provider feeds that leave out each provider's own blocks are a possible later refinement.

## 5. Shared
```
Notification   id, companyId, recipientType (user|tenant|guest), recipientId, kind, title, body, link, readAt, emailedAt
OutboundEmail  id, to, template, subject, status (queued|sent|failed), driver (log|smtp), error, sentAt   ← email log + retry
AuditLog       id, companyId, actorType (user|tenant|guest|system), actorId, action, entityType, entityId, propertyId?,
               before (json), after (json), ip, userAgent, createdAt   (insert-only)
ExportJob      id, companyId, dataset (invoices|payments|expenses|reservations), params (json), rowCount, fileId, createdById, createdAt
AccountMapping id, companyId, sourceKind (invoice_line|expense_category|reservation_line|payment_method), sourceKey, qbAccount, qbClass?, taxCode?
JobRun         id, job, startedAt, finishedAt, status, detail  + advisory lock per job (no Redis)
```

## 6. QuickBooks-style CSV (brief §8.6)
Columns for every dataset: `Date, Customer/Guest, Property, Unit, Account, Class, Amount, Tax, Memo, Reference, Type`. Amount in dollars with 2 decimals, dates `MM/DD/YYYY`. `Account` and `Class` come from `AccountMapping` (default Class = property name, which is how QuickBooks Online tracks rentals by property). Exact column headers for a QBO "bank/transactions" or "invoices" import will be validated against QBO's importer in Phase 4 (see risks R-6).
