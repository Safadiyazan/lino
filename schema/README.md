# Canonical Contracts (`schema/`)

Single source of truth shared between the TypeScript browser app (`src/`) and Python stdlib ML/ADK workbench (`ml/`). Parity is enforced automatically in CI via `tests/cadEngine.test.ts`, `tests/adk.test.ts`, `ml/tests/test_workbench.py`, and `ml/tests/test_adk.py`.

| Contract | Version | Scope |
| :--- | :--- | :--- |
| [`lino-dsl.v1.json`](lino-dsl.v1.json) | `1.0.0` | Frozen `Lino-IR` command batch envelope, `DSL_LIMITS`, 2 active packs (`drafting`: 9 tools, `redline`: 5 tools), `abstain`, and 2 fail-closed Phase-2 stubs (`site_massing`, `forma_analysis`). |
| [`lino-trace.v1.json`](lino-trace.v1.json) | `1.0.0` | Canonical ADK trace envelope (`200`-entry ring buffer cap, `240`-char text limits, `90`-day retention TTL, 7 phases, 5 providers, 3 specialists, 17 required fields). |

## Evolution Policy (Expand-Contract Semver)
- **Additive optional fields** → minor bump (`1.1.0`), preserving N-1 compatibility.
- **Breaking keys or semantics** → major bump (`2.0.0`), never mutated silently in place.
- Full specification: [`docs/LINO_DSL_SPEC.md`](../docs/LINO_DSL_SPEC.md).
