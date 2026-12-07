# Openfront Rental design tokens (Short-Term module)

Sources: `../openfront-rental/app/globals.css`, `app/dashboard/globals.css`, `features/storefront/styles/storefront.css` + `booking.css`, `features/platform/operations/components/PlatformUI.tsx`, `features/platform/lib/navigation.ts`.

Openfront has **two visual identities**, and we keep both:
1. **Host dashboard** (`/dashboard/**`): neutral zinc shadcn. Used inside the Short-Term module on the landlord side.
2. **Guest storefront** (`.stay-root`): warm "paper" palette, serif display type, pill buttons, brand-hue tint. Used for the guest side (search, listing, quote, checkout, trip, agreement, messages).

---

## 1. Host dashboard

| Item | Value |
|---|---|
| Fonts | `--font-sans: Geist` (via `next/font/google` in `app/layout.tsx`; `globals.css` also keeps an offline system-stack fallback `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI"`). Mono: Geist Mono. |
| Radius | `--radius: 0.625rem`; sm `-4px`, md `-2px`, lg `=`, **xl `+4px`** (cards are `rounded-xl` = 14px) |
| Shadow | Tailwind default `shadow-xs` on cards and tile grids |
| Dark mode | Tokens exist (`.dark`); no prominent toggle in the dashboard |
| Plugin | `tailwindcss-animate` |

### Colors, light
| Token | oklch |
|---|---|
| background / card / popover | `1 0 0` (pure white) |
| foreground | `0.141 0.005 285.823` (zinc-950) |
| primary | `0.21 0.006 285.885` (**zinc-900, near-black**) / fg `0.985 0 0` |
| secondary / muted / accent | `0.967 0.001 286.375` (zinc-100) |
| muted-foreground | `0.552 0.016 285.938` (zinc-500) |
| destructive (+fg) | `0.577 0.245 27.325` |
| border / input | `0.92 0.004 286.32` (zinc-200) |
| ring | `0.705 0.015 286.067` (zinc-400) |
| sidebar | `0.985 0 0`; accent zinc-100; primary zinc-900; border zinc-200 |
| charts | same as OpenKOS defaults (shadcn) |

### Colors, dark
background/card/popover `0.141 0.005 285.823`; primary `0.985 0 0`; secondary/muted/accent/border/input `0.274 0.006 286.033`; muted-fg `0.705 0.015 286.067`; ring `0.442 0.017 285.786`; sidebar `0.21 0.006 285.885`, sidebar-primary `0.488 0.243 264.376`.

### Operational tones (dot badges and callouts), Tailwind palette
| Tone | Dot | Text | Callout surface |
|---|---|---|---|
| neutral | `zinc-400` | foreground | `border-border bg-muted/40` |
| success | `emerald-500` | `emerald-700` / dark `emerald-400` | `emerald-200 / emerald-50 / emerald-950` |
| warning | `amber-500` | `amber-700` / `amber-400` | `amber-200 / amber-50 / amber-950` |
| danger | `rose-500` | `rose-700` / `rose-400` | `rose-200 / rose-50 / rose-950` |
| info | `sky-500` | `sky-700` / `sky-400` | `sky-200 / sky-50 / sky-950` |

**StatusBadge is a dot, not a pill:** `inline-flex h-6 gap-1.5 text-xs font-medium text-foreground/80` + `size-1.5 rounded-full ring-[3px]` dot. **Pill** = `h-6 rounded-md border px-2 text-xs` in tone surface. This differs from OpenKOS (filled badge); keep each module's own.

### Layout primitives (PlatformUI)
- **Top bar:** `h-16 border-b`, `SidebarTrigger` + vertical separator + breadcrumbs (phones keep last 2 crumbs) + assistant button (dropped).
- **PageHeader:** `px-4 pb-5 pt-5 md:px-6 md:pt-6`; optional back link (`ArrowLeft`, `text-sm text-muted-foreground`); title `text-2xl font-semibold tracking-tight`; badges inline; description `mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground`; meta row with icon items; actions right (`lg:flex-row`).
- **StatTiles:** joined tile strip `grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-xs`, tile `bg-card px-4 py-3.5`, label `text-xs font-medium text-muted-foreground`, value `text-2xl font-semibold tabular-nums tracking-tight`; tiles can be filter links (active = `bg-muted/60` + 2px foreground underline).
- **Section (card):** `rounded-xl border bg-card shadow-xs overflow-hidden`; header `border-b px-4 py-3`, title `text-sm font-semibold` with optional icon + count chip (`rounded-md bg-muted px-1.5 text-xs`); footer `border-t bg-muted/30 px-4 py-2.5 text-xs`.
- **DetailGrid:** `xl:grid-cols-[minmax(0,1fr)_22rem]` main + aside. **TwoColumn:** `lg:grid-cols-2 gap-6`.
- **DescriptionList:** `divide-y`, rows `px-4 py-2.5 text-sm`, label muted left, value right `font-medium`.
- **FactGrid:** `dt text-xs text-muted-foreground`, `dd mt-1 text-sm font-medium`.
- **EmptyState:** centered; icon in `size-11 rounded-xl border bg-background shadow-sm` tile; title `text-sm font-semibold`; description `max-w-sm text-sm leading-6 text-muted-foreground`; actions below. **EmptyRow:** `px-4 py-6 text-center text-sm text-muted-foreground`.
- **Forms:** full pages (not sheets) for create/edit: listing, property, rate plan; `GuardedForm` (unsaved-changes guard), `MoneyInput`, `StayRangeField`, popover controls. Mobile: pinned save bar (`data-pinned-save`).
- **Touch rules (keep):** inputs 16px font at all widths; on `max-width:767px` or `pointer: coarse`, buttons and inputs `min-height: 2.75rem`.
- **Sidebar:** shadcn `Sidebar collapsible="icon"`; "Dashboard" link, then group **Platform** with standalone **Today**, and collapsible groups: Host operations (Properties, Listings, Calendar, Tasks), Guest operations (Reservations, Agreements, Guests, Inbox), Commercial (Pricing, Payments, Payouts, Reports), Configuration (Channels, Reviews, Store Settings). Each nav item has a tone color name (emerald, teal, cyan, blue, slate, indigo, sky, amber) used for tiles on the dashboard home.

---

## 2. Guest storefront (`.stay-root`)

| Token | Value |
|---|---|
| `--stay-brand-hue` | `155` (green; set from Store Settings "accent theme") |
| paper / paper-2 / paper-3 | `oklch(97.3% .011 85)` / `94.8% .014 83` / `91.5% .018 80` (warm off-white) |
| surface | `oklch(99.5% .004 85)` |
| ink / ink-2 / muted / faint | `23% .03 h` / `37% .024 h` / `49% .018 h` / `65% .012 h` |
| line / line-strong | `89% .013 85` / `81% .016 85` |
| accent / hover / ink / soft / tint / on-accent | `42% .085 h` / `35% .08 h` / `32% .07 h` / `94.5% .03 h` / `89% .05 h` / `98.5% .008 h` |
| lamp (ratings) | `76% .13 70`, soft `95.5% .04 82` |
| danger / soft | `48% .16 28` / `96.5% .022 28` |
| ok / soft, warn-soft | `44% .1 152` / `95.8% .03 152`, `96.3% .035 85` |
| focus | `52% .14 h`, 3px outline, 3px offset |
| radii | sm 8px, r 12px, lg 18px, xl 24px; buttons/badges `999px` (pills) |
| shadows | sm `0 1px 2px ink/.07`; base adds `0 10px 30px -12px /.16`; lg `0 28px 60px -20px /.28` (ink-tinted) |
| display font | `--font-stay-display` (Fraunces), fallback `'Iowan Old Style', 'Palatino Linotype', Georgia, serif`; weight 400, `SOFT 50`, tracking `-.022em`, leading 1.04 |
| body font | Geist / system sans, 1rem, line-height 1.6, `ss01`, `cv11` |
| h1 / h2 / h3 | `clamp(2.5rem,5.2vw,4.4rem)` / `clamp(1.75rem,3vw,2.5rem)` / 1rem 650 |
| layout | shell `min(100% - 2*gutter, 82rem)`, gutter `clamp(1rem,4vw,2.5rem)`, sticky header `4.25rem` |
| buttons | `.stay-button` pill, min-height 2.9rem (large 3.35rem), accent fill; variants quiet / danger / light; icon button 2.75rem circle |
| overline | `.75rem 650 uppercase tracking .12em`, muted |
| motion | `--stay-ease: cubic-bezier(.2,.7,.2,1)`; press `scale(.98)` |
| scheme | light only (`color-scheme: light`) |

### Our guest site: neutral variant (owner request, DECISIONS D-026)
Same structure, type scale, radii, pill buttons, spacing and Fraunces headings as above, but **no hue**: every `oklch(L C h)` token keeps its lightness and drops chroma to 0 (paper `97.3% 0 0`, paper-2 `94.8% 0 0`, paper-3 `91.5% 0 0`, surface `99.5% 0 0`, ink `23% 0 0`, ink-2 `37% 0 0`, muted `49% 0 0`, faint `65% 0 0`, line `89% 0 0`, line-strong `81% 0 0`, accent `23% 0 0` (near-black), accent-hover `33% 0 0`, accent-ink `23% 0 0`, accent-soft `95% 0 0`, accent-tint `89% 0 0`, on-accent `98.5% 0 0`, focus `35% 0 0`, shadows `oklch(25% 0 0 / a)`). Status colors (danger, ok, warn, lamp for ratings) keep their hues, because they carry meaning. No accent setting in Admin.
