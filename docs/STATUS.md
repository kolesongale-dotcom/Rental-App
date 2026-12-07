# Status

## Current phase: 0 (Inventory), complete. Owner answers recorded (2026-12-06); ready for Phase 1 on go-ahead.

### Phase 0 deliverables
| Deliverable | File |
|---|---|
| OpenKOS feature inventory (keep / adapt / drop + why) | `docs/inventory/openkos-features.md` |
| Openfront Rental feature inventory | `docs/inventory/openfront-features.md` |
| Screen inventory with reference routes → our routes | `docs/inventory/screens.md` |
| OpenKOS design tokens | `docs/design/openkos-tokens.md` |
| Openfront design tokens (dashboard + storefront) | `docs/design/openfront-tokens.md` |
| Data model proposal | `docs/data-model.md` |
| Risks | `docs/risks.md` |
| Decisions | `docs/DECISIONS.md` |
| Persisted design system (shell + launcher) | `design-system/rental-portal/MASTER.md`, `pages/launcher.md`, `pages/shell.md` |
| License notices | `NOTICE.md` |

### How Phase 0 was done
- Read code and docs of both references. Not run: OpenKOS needs PHP 8.4 (brief says prefer reading); Openfront can run via `docker compose up openfront` in the parent folder (port 3001) and will be used for side-by-side screen comparison from Phase 1 on.
- Launcher colors and sizes were pixel-sampled from `launcher-reference.png`.
- ui-ux-pro-max: plugin installed by the owner; skill scripts run with `py` (Python 3.14). `python`/`python3` on this machine are Microsoft Store stubs. Command used:
  `py ~/.claude/skills/ui-ux-pro-max/scripts/search.py "property management landlord rental admin dashboard professional editorial serif calm" --design-system --persist -p rental-portal --page launcher -f markdown -o .`
- Reference folders were only read, never modified.

### Owner answers (recorded in `DECISIONS.md` D-018 to D-025)
- Top bar Option A, neutral; screenshot gives block structure only (no green, no serif).
- Name "Rentals"; no reference-app names in the UI.
- Time zone America/New_York; properties in PA/NJ.
- No Airbnb/Vrbo/channel sync. No payment processing: pasted payment links + manual payment records.
- Drops confirmed, including payouts/owner statements.
- Exports are Excel-friendly CSV (no QuickBooks yet). Guest bookings confirm instantly.

### Still open (not blocking Phase 1)
- Sample of the owner's Excel model when it exists (Phase 4, to check export columns).

### Not yet started
Phase 1 (foundation): repo setup, Docker, Prisma, auth, invitations, roles, property access, shell, launcher, Admin users/roles, seed data, permission tests.
