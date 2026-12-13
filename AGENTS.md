# AGENTS.md

1. Run `npm run check` and `npm run check:browser-fixture` after code changes; do not mark manual items in `docs/STAGE0_ACCEPTANCE.json` as `PASS` without real Chrome/Word/WPS evidence.
2. Append a short entry to `REGRESSION_LOG.md` for code changes (enforced by `npm run check:regression-log`).
3. Preserve uncommitted local changes; do not add network calls, runtime dependencies, or extra manifest permissions (enforced by `npm run check:invariants`).
