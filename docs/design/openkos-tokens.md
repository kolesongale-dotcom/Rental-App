# OpenKOS design tokens (Long-Term module)

Source: `../OpenKos/resources/css/app.css`, `components.json`, `resources/js/components/**`.
These values apply **inside the Long-Term module and the tenant portal**. Port them as-is; do not restyle.

## Base
| Item | Value |
|---|---|
| shadcn style | `new-york`, base color `neutral`, CSS variables, icons `lucide` |
| Tailwind | v4, `@custom-variant dark (&:is(.dark *))`, `tw-animate-css` |
| Font (sans) | `'Instrument Sans', ui-sans-serif, system-ui, sans-serif` (loaded via Laravel `@fonts`; we will self-host Instrument Sans with `next/font`) |
| Radius | `--radius: 0.625rem` (10px); `lg = radius`, `md = radius - 2px`, `sm = radius - 4px` |
| Dark mode | Yes, class-based (`.dark`), user toggle Light / Dark / System (`appearance-tabs.tsx`, `theme-toggle-button.tsx`) |

## Shadows (very soft; `oklch(0 0 0 / a)`)
| Token | Value |
|---|---|
| `--shadow-2xs` | `0 1px 2px 0 / 0.02` |
| `--shadow-xs` | `0 1px 2px 0 / 0.03` |
| `--shadow-sm` | `0 1px 3px 0 / 0.03, 0 1px 2px -1px / 0.02` |
| `--shadow-md` | `0 4px 6px -1px / 0.03, 0 2px 4px -2px / 0.02` |
| `--shadow-lg` | `0 10px 15px -3px / 0.04, 0 4px 6px -4px / 0.02` |
| `--shadow-xl` | `0 20px 25px -5px / 0.04, 0 8px 10px -6px / 0.02` |

## Color: light (`:root`)
| Token | oklch |
|---|---|
| background | `0.986 0.003 240` (faint cool gray) |
| foreground | `0.145 0 0` |
| card / popover | `1 0 0` |
| primary | `0.5698 0.2247 259.814` (**blue**, ≈ `#2563eb`-ish) |
| primary-foreground | `0.985 0 0` |
| secondary | `0.97 0 0` / fg `0.205 0 0` |
| muted / accent | `0.965 0.003 240` |
| muted-foreground | `0.48 0.01 240` |
| destructive | `0.577 0.245 27.325` |
| border / input | `0.9 0.005 240` |
| ring | = primary |
| chart-1..5 | `0.646 0.222 41.116`, `0.6 0.118 184.704`, `0.398 0.07 227.392`, `0.828 0.189 84.429`, `0.769 0.188 70.08` |
| sidebar | `1 0 0`; sidebar-accent `0.955 0.003 240`; sidebar-primary = primary; sidebar-border = border |

## Color: dark (`.dark`)
| Token | oklch |
|---|---|
| background | `0.13 0.006 240` |
| card / popover / sidebar | `0.18 0.005 240` |
| foreground | `0.985 0 0` |
| primary / ring / sidebar-primary | `0.65 0.2 259.814` |
| secondary / muted / accent | `0.24 0 0` |
| muted-foreground | `0.708 0 0` |
| destructive / -foreground | `0.396 0.141 25.723` / `0.637 0.237 25.331` |
| border / input | `0.269 0 0` |
| chart-1..5 | `0.488 0.243 264.376`, `0.696 0.17 162.48`, `0.769 0.188 70.08`, `0.627 0.265 303.9`, `0.645 0.246 16.439` |

## Status "surfaces" (OpenKOS-specific, used by `StatusBadge`, callouts, metric icons)
Each hue has 4 tokens: `surface-X` (bg), `-foreground` (text), `-border`, `-icon` (icon tile bg).

| Hue | light bg / fg / border / icon | dark bg / fg / border / icon |
|---|---|---|
| blue (245) | `.97 .015` / `.40 .18` / `.88 .03` / `.93 .03` | `.20 .03` / `.78 .14` / `.28 .05` / `.26 .05` (hue 240) |
| green (150) | `.97 .015` / `.40 .17` / `.88 .03` / `.93 .03` | `.20 .03` / `.78 .14` / `.28 .05` / `.26 .05` |
| amber (85; fg 75) | `.975 .018` / `.46 .16` / `.88 .03` / `.93 .03` | `.21 .035` / `.82 .14` / `.29 .06` / `.27 .06` |
| red (25) | `.97 .018` / `.46 .20` / `.88 .03` / `.93 .03` | `.20 .035` / `.80 .16` / `.29 .06` / `.27 .06` |
| purple (300) | `.97 .018` / `.42 .18` / `.88 .03` / `.93 .03` | `.20 .035` / `.80 .15` / `.29 .06` / `.27 .06` |

Badge recipe: `bg-surface-X/70 text-surface-X-foreground border-surface-X-border/80` on a shadcn `<Badge>`; neutral states use `variant="secondary"` or `"outline"`.

### Status → color map (keep exactly)
- **Unit:** available=green, occupied=blue, maintenance=amber, unavailable/archived=secondary
- **Lease:** active=green, renewed=blue, expired/terminated=secondary
- **Invoice / rent:** pending=amber, due/due_today=amber, due_soon=blue, partial=blue, overdue=red, paid=green, upcoming=outline, cancelled/void=secondary
- **Payment:** confirmed/verified=green, pending=amber ("Awaiting Verification" in tenant portal), cancelled="Rejected" secondary
- **Maintenance:** reported=blue, in_progress=purple, resolved=green, cancelled=secondary
- **User / app access:** active=green, invited=outline/amber "Invite pending", disabled=secondary
- **Inspection condition:** good=green, fair=amber, damaged=red
- Lease list "payment review pending" = pulsing purple dot.

## Layout & spacing patterns
- **App shell:** shadcn `Sidebar` `variant="inset"`, `collapsible="icon"`; sidebar header = logo; sections with UPPERCASE group labels: OVERVIEW, DAILY OPERATIONS, PORTFOLIO, ADMINISTRATION, SETTINGS; collapsible children for Expenses / Inspections / Properties. `AppSidebarHeader` holds breadcrumbs.
- **Page padding:** `p-4 md:p-6 lg:p-8`; page title `text-2xl font-bold tracking-tight sm:text-3xl`; header row `mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`; action buttons `shadow-xs`, secondary actions `bg-card`.
- **Section heading (`Heading`):** `text-xl font-semibold tracking-tight` + `text-sm text-muted-foreground` description, `mb-8`. Small variant `text-base font-medium`.
- **Metric cards:** grid `gap-4 sm:grid-cols-2 lg:grid-cols-5`; cards `rounded-xl border bg-card p-4 shadow-2xs`.
- **Dashboard body:** `grid gap-8 lg:grid-cols-12` (7 / 5 split).
- **Workspace pages** (property, unit, lease, tenant, user, role): `EntityWorkspaceLayout` + `WorkspaceTabs` (tabs as routes) + `WorkspaceTable`.
- **Lists:** `DataTable` (search input, filter bar, sort headers, pagination, per-page 15), row click opens a **detail Sheet**; row actions in `EllipsisVertical` dropdown.
- **Forms:** right-side `Sheet`; body `flex flex-1 flex-col justify-between gap-6 overflow-y-auto px-4 pt-4 pb-6`; fields `space-y-6`; footer `flex justify-end gap-4` with outline Cancel + primary Save; no `SheetFooter`.
- **Empty state:** `Card` → `CardContent py-16`, `PackageOpen size-12 text-muted-foreground`, `text-sm` message, optional primary button.
- **Enter animation:** `.workspace-enter` 0.2s ease-out, 4px rise + fade.
- **Toasts:** `sonner`.
- **Mono:** references (lease no., invoice no.) in `font-mono text-xs`.

## Auth screens
`auth-simple-layout` (centered card-less simple layout) is the active template; split and card variants exist but are unused.
