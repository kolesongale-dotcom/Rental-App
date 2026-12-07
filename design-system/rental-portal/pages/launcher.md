# Launcher (home) page overrides

> Replaces the generator's generic page file. Values measured from `launcher-reference.png`
> (1189×705 screenshot, pixel-sampled in Phase 0). These override `MASTER.md` for the home screen.

## Layout
- Page background: `#f6f6f7` (light gray). No sidebar on the launcher; the shared top bar sits above.
- Content column: **928px** wide in the screenshot (cards 300px + 14px gaps), centered. Use `max-w-[58rem] mx-auto px-4`.
- Thin horizontal rules (`1px #e2e3e4`) above the greeting block and below the card grid.
- Greeting block: ~45px gap below the top rule.
- Grid: **3 columns** at desktop (`lg:grid-cols-3`), 2 at tablet (`sm:grid-cols-2`), 1 on phones. Gap **14px** (`gap-3.5`).
- Equal-height rows (cards in a row share height; sub-page list pinned to the bottom with `mt-auto`).

## Typography
- Greeting `Good evening, {first name}`: serif display, ~36px (`text-4xl`), weight ~700, color `#17181a`, tight tracking.
- Subtitle `Where are you working today?`: sans, 14px, `#494a4d`.
- Card heading: same serif display, ~22px (`text-[1.375rem]`), bold, `#17181a`.
- Card description: sans 13–14px, `#494a4d`, line-height ~1.45, max 2 lines.
- Sub-page list: sans 12px, `#797a7d`, items joined by ` · `, wraps freely; line-height ~1.45.
- **Fonts (best reading of the screenshot):** display = **DM Serif Display** (high-contrast didone with ball terminals); body = **DM Sans**. Self-host both with `next/font/google` (`display: 'swap'`). If Phase 1 comparison shows a mismatch, try Fraunces 700 (already used by the Openfront storefront) as the fallback choice.

## Card
- Background `#ffffff`, border `1px solid #e2e3e4`, **square corners** (radius 0), no shadow.
- Padding ~22px (`p-[22px]`); measured card height ~236px for 3-line sub-page lists.
- Icon tile: **40×40px** square, background `#e5f3e7` (pale green), lucide icon 20px stroke `#16a34a`, ~2px radius. 20px gap below the tile.
- Accent: **`#16a34a`** (Tailwind `green-600`).
- **Hover / focus-visible:** border turns `#16a34a` on all sides and the **bottom border thickens to 3px** (draw it with `box-shadow: inset 0 -2px 0 #16a34a` or an `::after` so the layout does not shift). Transition 150ms.
- Whole card is one link (`<Link>`), with `aria-describedby` on the description. Sub-page names are plain text, not separate links (matches the screenshot; avoids tiny nested targets). Optional later: make them links with ≥24px targets.
- External card variant (screenshot "Crew") shows an `ExternalLink` icon top-right and a single muted line instead of sub-pages. Not needed now.

## Cards (from BUILD_PROMPT §5)
| # | Title | Icon (lucide) | Description | Sub-pages |
|---|---|---|---|---|
| 1 | Long-Term Rentals | `KeyRound` or `Building2` | Properties, leases, tenants, rent and maintenance. | Dashboard · Properties · Leases · Tenants · Invoices · Payments · Maintenance · Reports |
| 2 | Short-Term Rentals | `CalendarDays` | Stays, calendar, rates and guests. | Calendar · Reservations · Properties · Rates · Guests · Messages · Channels · Reports |
| 3 | Admin | `Settings` | Users and roles, company settings, exports and the audit log. | Users · Roles · Company settings · Exports · Audit log |

Cards the user has no permission for are **not rendered** (BUILD_PROMPT §5). The MASTER rule "explain unavailable nav" is overridden here by the brief.

## Greeting logic
- Morning 05:00–11:59, afternoon 12:00–16:59, evening otherwise, in the **company time zone** (not the server's).
- `{first name}` = first token of the user's name; fall back to "there".

## Accessibility checks (from MASTER, kept)
- Text contrast: `#494a4d` on white = 8.9:1; `#797a7d` on white = 4.3:1 (fails AA for 12px) → bump sub-page color to **`#737477`** (4.7:1) — visually indistinguishable.
- Visible focus ring = the hover treatment plus a 2px outline offset.
- Respect `prefers-reduced-motion` (no transition).
- `#16a34a` on white = 3.3:1: fine for the icon and border (non-text, ≥3:1), never use it for small text.
- Card touch target is the whole card (≥44px).
- `<h1>` = greeting, each card title = `<h2>`.
