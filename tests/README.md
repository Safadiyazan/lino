# Verification Suite (`tests/` & `ml/tests/`)

Hermetic unit, parity, security, and edge-gateway tests run on every push and PR via [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

| Suite | Command | Coverage |
| :--- | :--- | :--- |
| **TypeScript CAD Engine & DSL Parity** | `node --test tests/cadEngine.test.ts` | `schema/lino-dsl.v1.json` parity, `< 600` token budget, digest sanitization, fail-closed validator, all 14 active tools, Level-0 router, max-1 self-correction, hostile boundary cases. |
| **Browser ADK & Cloudflare Worker Stub** | `node --test tests/adk.test.ts` | `schema/lino-trace.v1.json` parity, skill registry, 4-layer guardrails, secret/PII redaction, pinned endpoint allowlist, circuit breaker & failover, HITL approval hold/commit, healthy-abstain isolation, Worker `403`/`401`/`503`/`413`/`400`/`429`/`200` checks. |
| **Python ML Workbench & ADK (stdlib)** | `PYTHONPATH=ml python3 -m unittest discover -s ml/tests -p 'test_*.py' -v` | Schema/engine equivalence, zero-leakage split check, paraphrase verifier, trace parity, guardrails, breaker/self-repair, distiller leakage gate, trajectory eval, `colab_utils --dry-run`, notebook JSON/branch checks. |
