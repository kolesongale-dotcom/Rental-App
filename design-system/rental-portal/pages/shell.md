# Shared shell overrides (header, module switcher, property switcher, user menu)

> Status: **settled.** Owner chose **Option A** (one shared bar, same look in every module), restyled neutral: no green, no serif (2026-12-06, DECISIONS D-007).

## Structure (settled)
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [≡] Home  │ Long-Term ▾ │ Property: All properties ▾ │      🔔   (JD) Jane ▾  │  ← shared top bar, 56px
├──────────────┬───────────────────────────────────────────────────────────────┤
│ module's own │  module's own page (breadcrumbs, header, content)             │
│ sidebar      │                                                               │
│ (OpenKOS or  │                                                               │
│  Openfront)  │                                                               │
└──────────────┴───────────────────────────────────────────────────────────────┘
```
- **Top bar (shared, every landlord page except login):** Home link (back to launcher), module switcher (Long-Term / Short-Term / Admin; only permitted ones), property switcher (All properties + properties the user may access, filtered by module unit type), notifications bell, user menu (Profile, Security, Appearance (light/dark/system), Sign out; sign-out visually separated).
- **Below the bar:** each module renders its reference sidebar and page chrome unchanged (OpenKOS inset sidebar with UPPERCASE sections; Openfront sidebar with Today + collapsible groups and its own `h-16` breadcrumb bar).
- The property switcher writes the selection to the URL (`?property=`) and a cookie; list pages and dashboards filter by it. "All" is only offered when the user has access to more than one property.
- Phones: the top bar collapses to Home + module name + user avatar; module switcher and property switcher move into a sheet. Module sidebars keep their own off-canvas behavior.
- Tenant portal and guest pages do **not** use this shell (separate route groups and sessions).

## Look (Option A, neutral)
- One bar, identical in every module: white background (dark: card token), `1px` `zinc-200` bottom border, 56px high, **Geist** 14px.
- App name **"Rentals"** at the left as the Home link. No reference-app names or logos anywhere in the UI.
- Active module shown with a 2px `zinc-900` underline and `font-medium`; inactive items `text-muted-foreground`.
- Menus and switchers are shadcn `DropdownMenu` / `Popover` on the neutral zinc tokens (same values as `docs/design/openfront-tokens.md` §1), so the bar sits naturally above both modules.

Accessibility: skip-to-content link, `nav` landmarks with labels, menus are Radix (keyboard + `aria-expanded`), 44px hit areas on touch, focus ring visible on the bar's own background.
