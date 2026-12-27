# Deterministic 2D CAD Engine (`src/engine/`)

Pure, immutable geometry and contract layer. Every command batch is validated fail-closed before execution, and mutations commit atomically only after passing post-execution invariants.

| File | Responsibility |
| :--- | :--- |
| `dslSchema.ts` | TypeScript mirror of [`schema/lino-dsl.v1.json`](../../schema/lino-dsl.v1.json), `DSL_LIMITS`, `PACK_REGISTRY`, and compact `< 380`-token per-pack system prompts. |
| `sceneDigest.ts` | Builds sanitized `<SCENE_DATA>` context (`P99 = 344 < 600` tokens); strips control/bidi chars, `<`/`>`, injection phrases, and secrets/emails. |
| `validator.ts` | Fail-closed pre-flight checks (schema version, active packs, tool args, dangling IDs, degenerate geometry, locked-layer deletes/transforms, limits). |
| `cadEngine.ts` | Immutable execution of all 14 active tools (`drafting`: 9, `redline`: 5) with miter-clamped polyline offsets, **`MAX_CREATED_ENTITIES_PER_BATCH = 250`** cap, post-exec `validateSceneGraph()`, and finite `±1,000,000` coordinate rollback gate. |
| `level0Router.ts` | Zero-token deterministic classifier & exact-command router (`~0.1–2.2 ms`). |
| `dwgParser.ts` | Browser-local binary `.DWG` decoder (`@mlightcad/libredwg-web` WASM) with `*MODEL_SPACE` filtering, block expansion, bulge tessellation, and quantile auto-scaling. |
| `dxfParser.ts` | Client-side ASCII `.DXF` parser importing into a new sheet tab. |
| `snaps.ts` | OSNAP (`END` / `MID` / `CEN`) geometric snap helpers. |
| `exporter.ts` | Vector `.SVG` and print-ready commented `.PDF` report exporter. |
