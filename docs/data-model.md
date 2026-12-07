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
Company        id, name, legalName, address*, phone, email, timeZone (default 'America/New_York'), logoFileId,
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
                 startDate, endDate?, rentCents, paymentLinkUrl?, billingInterval (month|week|day|year), billingCount,
                 billingStrategy (advance|arrears), dueDay, depositCents, status (active|expired|terminated|renewed),
                 previousLeaseId, terminationDate, moveOutReason, lateFeeRuleId?, notes
LeaseTenant      leaseId, tenantId, isPrimary, joinedAt, leftAt          (unique leaseId+tenantId)
Occupant         id, leaseId, name, relationship, dateOfBirth?           (non-signing household members)
LeaseUnitHistory id, leaseId, fromUnitId, toUnitId, reason, effectiveDate
DepositSettlement id, leaseId, heldCents, refundCents, settledAt, statementSentAt; DepositDeduction id, settlementId, description, amountCents
Invoice          id, companyId, leaseId, number (unique), periodStart, periodEnd, issueDate, dueDate,
                 status (pending|partial|paid|overdue|void), totalCents*, paidCents*, paymentLinkUrl? (copied from lease, editable), voidedAt, voidReason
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
                 bookingMode (instant|request; default instant, DECISIONS D-022), currency 'USD', baseNightlyCents, securityDepositCents, minStay, maxStay,
                 advanceNoticeHours, bookingWindowDays, checkInTime, checkOutTime, houseRules (text[]),
                 paymentLinkUrl?, paymentDueHours (default 48), isSample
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
Reservation      id, companyId, listingId, unitId, guestId, quoteId?, confirmationCode (unique), source (direct|operator),
                 status (inquiry|pending|confirmed|in_stay|completed|cancelled|no_show), paymentStatus, checkIn (date), checkOut (date),
                 adults, children, infants, pets, money totals (cents), paymentLinkUrl?, paymentDueAt, bookingSnapshot (json, immutable), tripTokenHash, guestNotes, internalNotes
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
                 reason (reservation|quote_hold|owner_block|preparation|maintenance), source (direct|operator),
                 status (active|released|expired), reservationId?, summary, notes
CREATE EXTENSION btree_gist;
ALTER TABLE "CalendarBlock" ADD CONSTRAINT calendar_block_no_overlap
  EXCLUDE USING gist ("unitId" WITH =, nights WITH &&) WHERE (status = 'active');
```
- Every reservation, quote hold at checkout, owner block, prep and maintenance block is an active block. Postgres refuses two overlapping active blocks on the same unit, even under concurrent requests. Booking code also runs in a transaction with `SELECT … FOR UPDATE` on the unit and maps the constraint error (`23P01`) to "Those dates were just taken".
- No channel imports (DECISIONS D-018), so there is no "external" hold class. If Airbnb/Vrbo are ever connected, add a `channel_import` reason, a `ChannelFeed` table and a non-exclusive hold class (design notes kept in git history, commit `6fcc4cb`).
- Concurrency test: N parallel bookings for the same nights → exactly one succeeds.

## 5. Shared
```
Notification   id, companyId, recipientType (user|tenant|guest), recipientId, kind, title, body, link, readAt, emailedAt
OutboundEmail  id, to, template, subject, status (queued|sent|failed), driver (log|smtp), error, sentAt   ← email log + retry
AuditLog       id, companyId, actorType (user|tenant|guest|system), actorId, action, entityType, entityId, propertyId?,
               before (json), after (json), ip, userAgent, createdAt   (insert-only)
ExportJob      id, companyId, dataset (invoices|payments|expenses|reservations), params (json), rowCount, fileId, createdById, createdAt
ExportCategory id, companyId, sourceKind (invoice_line|expense_category|reservation_line|payment_method), sourceKey, label   ← Excel bucket per charge type
JobRun         id, job, startedAt, finishedAt, status, detail  + advisory lock per job (no Redis)
```

## 6. Excel-friendly CSV exports (brief §8.6, revised by DECISIONS D-024)
Datasets: invoices, payments, expenses, reservations. Same columns in every file: `Date, Type, Property, Unit, Tenant/Guest, Category, Amount, Tax, Memo, Reference`. Dates `MM/DD/YYYY`, amounts plain numbers with 2 decimals (negative for voids/refunds), UTF-8 with BOM so Excel opens it cleanly. `Category` comes from `ExportCategory`. Filters: date range, property, module.

## 7. Payments (DECISIONS D-020)
No gateway. `paymentLinkUrl` (validated `https://` URL) on Lease → Invoice and Listing → Reservation. Portal/guest pages show a **Pay** button opening the link in a new tab (`rel="noopener noreferrer"`). Money only changes when staff record a `Payment`/`StayPayment`.
