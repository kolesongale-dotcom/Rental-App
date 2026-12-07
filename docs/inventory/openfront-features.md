# Openfront Rental feature inventory → Short-Term module

Reference: `../openfront-rental` (Next.js 16 + KeystoneJS 6 GraphQL + Prisma + Tailwind 4/shadcn). License: **MIT** (`LICENSE`, © 2025 openship). Its README says "No top-level license file", which is wrong; the LICENSE file exists and governs.
Legend as in the OpenKOS file.

## Host side (`/dashboard/platform/*`)
| Feature | What it does | Decision | Notes |
|---|---|---|---|
| Today | Arrivals, departures, in-house guests, work waiting | **Keep** | Short-Term module home ("Dashboard"). |
| Properties | Homes, address, units ("accommodation units": type, maxGuests, bedrooms, beds, baths in half units, sq ft, floor), bedrooms/beds detail | **Adapt** | Shares our single `Property` / `Unit` tables with LT. Bedrooms/beds as a JSON or child table on the unit. |
| Listings | Public page per unit: title, slug, subtitle, description, status, booking mode (instant vs request), media, amenities, house rules, base rate, deposit, min/max stay, advance notice, booking window, readiness index ("sellability") | **Keep** | One listing per ST unit for now; schema allows more. |
| Collections / compare | Group listings for the storefront; compare page | **Drop** | Three units. |
| Calendar | Month grid per listing with reservations and blocks (reservation, quote hold, owner block, preparation, maintenance, channel import); add/release blocks | **Keep** | DB-level exclusion constraint added (Openfront has none, see below). |
| Tasks | Property tasks (housekeeping, inspection, maintenance) with rules, checklist, assignee, status, completion evidence; auto-created by task rules on checkout | **Keep** | Cleaning/turnover tasks auto-created per reservation (brief). |
| Reservations | List with status filters; detail page with stay, guest, money, line items, amendments, agreement, deposit, payments, refunds, tasks, messages; commands: confirm, check-in, check-out, cancel, no-show, amend dates/guests, reassign unit; new reservation (operator) | **Keep** | Status: inquiry, quoted, pending, confirmed, in_stay, completed, cancelled, no_show. Payment status: unpaid, partial, paid, partially_refunded, refund_pending, refunded. |
| Quotes | Tokenized quote (snapshot of pricing), expiry, consumed on booking | **Keep** | |
| Agreements | Versioned stay agreement, token signing link, typed-name signature + evidence (IP, UA, time), reissue link | **Keep** | Brief: "see trip details and agreement". |
| Guests | Profiles, parties (adults/children/infants/pets), verification status, stay history, notes | **Keep** | |
| Inbox / messages | Conversations per reservation, token-bound guest thread, host reply | **Keep** | Launcher calls it "Messages". Email notification of new messages. |
| Pricing | Rate plans (base nightly, min/max stay, advance notice, booking window, weekly/monthly discount bps, default plan, cancellation policy), seasonal rates (fixed price or ±bps adjustment, priority, min stay), fees (fixed / per night / per guest / percentage; cleaning, pet, extra; taxable; required/optional), tax rules (rate bps, inclusive, jurisdiction, registration no.), cancellation policies (versioned, free-cancel hours, rules) | **Keep** | `stayPricing.ts` behavior re-implemented and unit tested. Launcher calls it "Rates". |
| Payments | Manual records by hosts; Stripe card path; webhooks; attempt reconciliation; refunds review | **Adapt** | Manual only in Phases 1–4 (brief §8.7). Refunds recorded manually. Stripe behind the shared `PaymentGateway` interface later. |
| Security deposits & damage claims | Held/released/captured records (not custody) | **Keep** (deposits), **Later** (damage claims) | |
| Payouts & owner statements | Property owners, owner assignments, statements with lines, payout evidence | **Ask** | Only needed if the business manages units for other owners. Default: drop; owner/property reports come from Phase 4 reports. |
| Reports | Occupancy, revenue, owner net, task health, channel evidence | **Keep** | Owner net only if payouts kept. |
| Channels | Channel connections (provider airbnb/vrbo/booking_com/…; type ical/direct), channel listings (mapping + external URL), import iCal text or subscribed URL, sync events, data exchange jobs, last-sync and open import issues, export feed link per listing (signed key) | **Adapt** | Openfront refreshes **only on page load / button press** ("no timer or worker runs"). We add the 15-minute scheduler (brief §8.2). UI must state iCal = dates only. |
| Reviews | Guest/host review moderation | **Drop** | Direct bookings only; reviews live on Airbnb/Vrbo. |
| Store settings | Public identity, contact, localization, accent hue (storefront `--stay-brand-hue`) | **Adapt** | Becomes "Guest site" settings in Admin (name, contact, hue, policies text). Localization dropped. |
| Onboarding wizard, `/dashboard/init` first-admin | | **Adapt** | First owner is created by seed/CLI; everyone else by invite. |
| Generic Keystone list/item CRUD (`/dashboard/[listKey]`) | Raw model admin for settings managers | **Drop** | Every entity gets a real screen; no raw CRUD. |
| AI assistant (`/api/completion`, MCP transport) | | **Drop** | Out of scope. |
| Host organizations / memberships / marketplace settings | Multi-host tenancy | **Adapt** | Collapses into `Company` + `Membership`. |
| Roles | 30 boolean flags (`canRead*/canManage*` per area, people, roles, settings) | **Adapt** | Merged into one permission catalog with OpenKOS's (see data model). |
| Test-mode bookings, fixture origin flags | Demo data never exported to channels | **Keep** (idea) | Seed data flagged `isSample`, never exported to iCal. |

## Guest side (storefront)
| Feature | Decision | Notes |
|---|---|---|
| Landing (`/`), search (`/search`), stay detail (`/stays/[slug]`) with gallery, availability calendar, booking panel (dates, guests, pets) | **Keep** | Mounted under our guest route group (e.g. `/stay/...`), see screen inventory. |
| Quote → checkout (`/checkout/[quoteToken]`) → reservation | **Adapt** | No card payment: checkout ends in **"Request to book" / "Reserved, payment instructions sent"** with manual payment. Instant-book vs request kept per listing. |
| Trips (`/trips` entry by code + email, `/trips/[token]`) | **Keep** | Trip details, agreement status, cancellation request, messages link. |
| Agreements (`/agreements/[token]`) | **Keep** | |
| Messages (`/messages/[token]`) | **Keep** | |
| Guest account (`/account`, register, sign-in, reset) | **Keep (optional)** | Token links work without an account; account is a convenience. Separate guest session. |
| Help, policies, privacy, terms | **Keep** | Text from Admin settings; we write our own copy. |
| Collections, compare | **Drop** | |

## Core rules worth carrying over (behavior, re-implemented)
- Dates are **date-only strings**, check-out exclusive; overlap = `aStart < bEnd && bStart < aEnd`.
- Pricing: per-night rate = highest-priority seasonal rate covering that night (fixed price or ±bps of base) else base; weekly discount from 7 nights, monthly from 28, never both, spread across nights; minimum stay = max(base, any night's seasonal min); fees only if required (pet fees only with pets); percentage fees and taxes on the discounted lodging; inclusive taxes disclosed, not added; integer cents, bps math with `Math.round`.
- Booking: locks listing + unit + quote rows (`FOR UPDATE`), re-validates quote snapshot, retries on serialization failure. **No DB constraint** guards overlaps in Openfront; we add one (brief §8.1).
- iCal import: UID required, `STATUS:CANCELLED` releases a block, events missing from a full subscribed feed are released, checksum de-dupes unchanged feeds, conflicts recorded as import issues (not silently overwritten). Export: confirmed reservations + active blocks, no guest data, signed feed key, `Cache-Control: private, max-age=300`.
