# Status

## Current phase: 0 (Inventory), complete, waiting for owner go-ahead and answers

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

### Open questions (block Phase 1)
See the end-of-phase summary; answers will be recorded in `DECISIONS.md`.

### Not yet started
Phase 1 (foundation): repo setup, Docker, Prisma, auth, invitations, roles, property access, shell, launcher, Admin users/roles, seed data, permission tests.
