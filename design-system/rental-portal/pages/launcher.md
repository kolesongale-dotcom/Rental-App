# Launcher (home) page overrides

> Overrides `MASTER.md` for the home screen. Per the owner (2026-12-06): from `launcher-reference.png`
> take **only the simple block structure**. Its green accent, serif fonts and other branding are **not** used.

## Structure (from the screenshot)
- A greeting block, then a grid of large blocks, one per area of the app.
- Content column centered, ~58rem wide (`max-w-[58rem] mx-auto px-4`); thin horizontal rules above the greeting and below the grid.
- Grid: 3 columns on desktop (`lg:grid-cols-3`), 2 on tablet (`sm:grid-cols-2`), 1 on phones; small gap (~14px, `gap-3.5`).
- Each block, top to bottom: icon tile (40×40) → heading → one-line description → small muted list of sub-pages joined by ` · `, pinned to the bottom (`mt-auto`) so blocks in a row share height.
- Plain blocks: white surface, 1px border, square corners, no shadow, padding ~22px.
- The whole block is one link. Hover/focus: border darkens and the bottom edge thickens (drawn with an inset shadow so nothing shifts), 150ms, off under `prefers-reduced-motion`.

## Look (neutral, shared with the shell; see `shell.md`)
- Page background `zinc-50`-ish neutral gray; block surface white; border `zinc-200`; hover border and bottom edge `zinc-900`.
- Icon tile: `bg-muted` (zinc-100) with a lucide icon in `foreground`.
- Font: **Geist** (sans) for everything. Greeting `text-3xl font-semibold tracking-tight`; block heading `text-lg font-semibold`; description `text-sm text-muted-foreground`; sub-pages `text-xs text-muted-foreground`.
- Dark mode: same structure on the dark neutral tokens.

## Blocks
| # | Title | Icon (lucide) | Description | Sub-pages |
|---|---|---|---|---|
| 1 | Long-Term Rentals | `Building2` | Properties, leases, tenants, rent and maintenance. | Dashboard · Properties · Leases · Tenants · Invoices · Payments · Maintenance · Reports |
| 2 | Short-Term Rentals | `CalendarDays` | Stays, calendar, rates and guests. | Calendar · Reservations · Properties · Rates · Guests · Messages · Reports |
| 3 | Admin | `Settings` | Users and roles, company settings, exports and the audit log. | Users · Roles · Company settings · Exports · Audit log |

"Channels" was removed from block 2 (no Airbnb/Vrbo connection; see DECISIONS D-018). Blocks the user has no permission for are not rendered.

## Greeting
"Good morning / afternoon / evening, {first name}" (05:00–11:59 / 12:00–16:59 / other) in the company time zone (`America/New_York`); subtitle "Where are you working today?".

## Accessibility
`<h1>` greeting, `<h2>` per block; muted text ≥ 4.5:1 on white (shadcn `muted-foreground` zinc-500 on white = 4.8:1 ✓); visible focus ring with 2px offset; whole block is the touch target.
