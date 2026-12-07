# Shared shell overrides (header, module switcher, property switcher, user menu)

> Status: **look pending the owner's choice** (see `docs/DECISIONS.md` D-007). Structure below is settled.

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

## Look: two options for the owner (D-007)
- **Option A, launcher style:** white bar, `1px #e2e3e4` bottom border, DM Sans 14px, module name in DM Serif Display, active module marked with the `#16a34a` green underline. Same bar on both modules, so it ties the app to the home screen. Small visual seam where the green/serif bar meets OpenKOS blue or Openfront black.
- **Option B, module native:** the bar uses the current module's own tokens (OpenKOS: Instrument Sans, blue active state; Openfront: Geist, zinc-900 active state). No seam inside a module, but the bar changes look when switching modules, and only the launcher carries the green/serif identity.

Accessibility (both options): skip-to-content link, `nav` landmarks with labels, menus are Radix (keyboard + `aria-expanded`), 44px hit areas on touch, focus ring visible on the bar's own background.
