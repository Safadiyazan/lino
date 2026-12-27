# Lino Agentic Drawing Language Design Doc (`Lino-IR v1.0.0` & `Lino-S` RFC)

| Attribute | Value |
| :--- | :--- |
| **Status** | Approved Specification — `Lino-IR v1.0.0` Frozen Wire Contract + `Lino-S` v1.1/v2 RFC |
| **Contracts** | [`schema/lino-dsl.v1.json`](../schema/lino-dsl.v1.json) (`1.0.0`), [`schema/lino-trace.v1.json`](../schema/lino-trace.v1.json) (`1.0.0`) |
| **Target Runtimes** | `Qwen/Qwen3-1.7B` (browser WebGPU primary; Run 1 **`76.0%`**, `3` ep.), `Qwen/Qwen3-4B` (WebGPU escalation), optional `TEACHER_API_KEY` offline paraphraser / deferred edge gateway, Level-0/1 deterministic routers |
| **Scope** | Specification & hardening backlog only; zero code/schema changes prior to hosted GPU QLoRA validation |

---

## 1. Executive Summary & Strategic Positioning (`/pm` + `/pmm`)

**Is Lino building a new scripting language for agents to manipulate drawings?**  
**Yes — specifically, a *non-Turing-complete*, statically bounded Command Intermediate Representation (`Lino-IR v1.0.0`), NOT a Turing-complete legacy CAD macro language.** Traditional CAD scripting macros embed loops, mutable global variables, recursion, file I/O, and arbitrary evaluation. Small browser-local models (`1.7B–4B`) fail reliably on unbounded programs, and untrusted macro output creates severe security risk. Instead, Lino decouples intent from geometry by compiling plain-English AEC requests into pure, bounded command batches executed by a deterministic 2D vector kernel over `(SceneGraph, ReviewPin[])` — completely isolated from viewport rendering (`SVG` today; `Canvas2D + R-Tree` -> `WebGL2` as swappable Two-Way Doors).

### Strict Two-Layer Narrative Separation

Non-technical AEC stakeholders do **not** buy or want to learn a new symbolic language. Therefore Lino separates its external workflow pitch from its internal compiler architecture:

- **External Stakeholder Press-Release One-Liner *(Zero Compiler Jargon)*:**
  > *"Lino turns any browser tab into a zero-install, local-first 2D CAD review and lightweight drafting workspace — letting non-CAD AEC stakeholders drop a `.dwg`, run plain-English markups and edits in under 2 minutes, and export print-ready deliverables with zero cloud file uploads."*

- **Internal Strategic Positioning (`X-Y-Z` Statement):**
  - **X (Acute Pain Replaced):** Eliminate the `~15–25 min`/cycle static-PDF screenshot markup workaround and `~10–20%` coordinate-loss rework *(bounded planning assumptions pending UXR)* experienced by **non-CAD-seat AEC reviewers, project managers, and project owners** *(bounded planning assumption: `~70–80%` of AEC project collaborators who lack heavy desktop CAD seats)*.
  - **Y (Measurable Target, Guardrails & Two-Tier Footprint):** Cut routine review/redline and simple layer-edit turnaround from `~15–25 min` to **`< 2 min`**, and lift execution-verified command match from **`34.7% [27.5, 42.6]`** (`level1_rule_router` measured baseline on `ml/data/golden_eval.jsonl`, `n=150`) to **`>= 80.0%`** (**`>= 65.0%`** per active slice), with **`0.0%`** invalid mutations, **`< 5.0%`** undo/revert rate, **`<= 4.5 s`** WebGPU P95, and **`$0.00/call`** local inference across an honest **Two-Tier Footprint**:
    - **Instant Core (zero weight download, any laptop):** `343.27 kB` raw / `102.07 kB` gzip UI shell (`index.html` + `index.js` + `index.css`) + lazy `7.88 MB` raw / `2.03 MB` gzip `.dwg` WASM decoder (`+217.30 kB` glue JS; currently duplicated in `dist/wasm/`) + zero-weight deterministic Level-0 commands.
    - **Opt-In Local WebGPU AI (one-time cached):** `~1.1 GB` (`Qwen3-1.7B-q4f16_1`) or `~2.4 GB` (`Qwen3-4B-q4f16_1`) weights loaded lazily on supported WebGPU laptops.
  - **Z (Technical Mechanism):** Compile plain-English intent via browser-local `Qwen3-1.7B/4B` (`Apache-2.0`; optional offline `TEACHER_API_KEY` paraphrasing) into **`Lino-IR v1.0.0`**, a non-Turing-complete deterministic command IR paired with a **lossless S-expression display projection (`Lino-S`)**, leaving all geometry math, snap invariants, and rendering strictly inside the client-side engine.

### Explicit v1 Non-Goals (with Rationale)

1. **No Turing-complete user/agent scripting (loops, recursion, `eval`, arbitrary macros):** Preserves guaranteed termination, static pre-flight validation, and high small-model reliability.
2. **No WebGL2 / `> 5,000`-entity mega-sheet drafting or 3D BIM/IFC modeling in v1:** Validates the lightweight review and drafting wedge on SVG first without triggering WebGPU/WebGL VRAM contention on 8 GB laptops.
3. **No mandatory cloud storage or hosted inference:** Preserves the zero-upload privacy boundary required for confidential municipal, utility, and defense drawings.
4. **No native binary `.dwg` write-back in v1:** Commented `.PDF` and vector `.SVG` review deliverables ship today; ASCII `.DXF` export is queued next in Phase 1.

### Unified Kill / Pivot Gates

- **ML Pivot Gate:** If distilled `Qwen3-1.7B` remains **`< 65.0%`** execution-verified match on `golden_eval.jsonl` (`n=150`) after Run 1 diagnostics + targeted Run 2 pass, escalate to `Qwen3-4B` as the primary WebGPU target (or restrict v1 auto-execution to `redline` + `level1_rule_router`).
- **Product Kill Gate:** If pilot users show **`< 50%`** task completion in under `2 min` OR **`> 30%`** drop-off on the opt-in WebGPU weight download prompt, ship v1 as Level-0 deterministic commands plus direct-manipulation drafting/redline tools and restrict WebGPU AI to opt-in workstation mode.

### Steelmanned Dissent & Decider Resolutions

| Dissent / Tension | Evidence | Decider Call Accepted |
| :--- | :--- | :--- |
| **`341 kB` shell claim vs. `7.88 MB` WASM + `1.1–2.4 GB` weights** | Bundling `libredwg-web.wasm` and local LLM weights breaks a blanket "under 350 kB" pitch. | Publish a **Two-Tier Footprint** everywhere: Instant Core (`343.27 kB` raw / `102.07 kB` gz shell + lazy `7.88 MB` raw / `2.03 MB` gz WASM, works with zero AI download) vs. Opt-In WebGPU AI (`~1.1–2.4 GB` cached once). |
| **SVG `<= 5,000`-entity cap vs. heavy sheet drafting** | Large civil submittals exceed 5k SVG DOM nodes and drop below 30 fps. | Keep SVG for v1 review/light drafting, avoiding premature WebGL2 + WebGPU VRAM contention; stage `Canvas2D + rbush` (`5k–30k`) before `WebGL2` (`> 30k`). |
| **Corporate laptops without WebGPU** | Many locked-down AEC laptops lack WebGPU or carry only 8 GB unified memory. | Deterministic Level-0 + direct canvas editing stay 100% functional with zero GPU; optional workstation Ollama (`localhost:11434`) or deferred HTTPS gateway remain opt-in. |
| **`.PDF`/`.SVG` handoff vs. binary `.dwg` write-back** | Designers want round-tripped `.dwg` files back from reviewers. | Ship commented `.PDF`/`.SVG` review handoffs today to validate the `~70–80%` non-CAD reviewer wedge immediately; add ASCII `.DXF` export next in Phase 1. |

---

## 2. Two-Layer Language Architecture, Doors & Steelmanned Alternatives (`/tl`)

```mermaid
flowchart LR
    NL["Plain-English Prompt\n(or Direct UI Action)"] --> L0["Level-0 / ADK Triage\n(Guardrails L1/L2, 0 tok)"]
    L0 -->|"Exact / Stub / Injection"| Val["Fail-Closed Validator\n(src/engine/validator.ts)"]
    L0 -->|"NL / Multi-Step"| LLM["Qwen3-1.7B / 4B (WebGPU)\nor Optional Edge Gateway (Deferred)"]
    LLM -->|"Lino-IR v1.0.0 JSON\n(Frozen Wire Contract)"| Val
    Val -->|"Invalid (max 1 retry)"| LLM
    Val -->|"Valid + L4 HITL Gate"| Kernel["Pure Deterministic Kernel\n(SceneGraph, ReviewPin[])"]
    Kernel -->|"Atomic Commit / Rollback"| VP["Swappable Viewport\nSVG <=5k | Canvas2D 5k-30k | WebGL2 >30k"]
    Val -.->|"json_to_linos() <-> linos_to_json()\n(Lossless Bijective Projection)"| LinoS["Lino-S Plan Receipt\n(Inspect Plan / Phase-2 RFC)"]
```

### One-Way Doors vs. Two-Way Doors

| Door Class | Architectural Commitment | Rationale |
| :--- | :--- | :--- |
| **One-Way Door** | `schema/lino-dsl.v1.json` envelope (`schema_version`, `pack`, `intent_summary`, `confidence`, `abstain_reason`, `commands`), 14 active tool signatures, and `schema/lino-trace.v1.json` | Shared by TypeScript engine, Python ML engine, datasets, evaluation harness, and fine-tuned weights. Evolves strictly via **expand-contract semver**: additive optional fields -> `1.1.0`; breaking key/semantic changes -> `2.0.0` (maintaining N-1 rollback). |
| **Two-Way Door** | `Lino-S` surface grammar & receipt formatting | Pure bijective view over `Lino-IR v1.0.0`; swappable with zero dataset or kernel migration. |
| **Two-Way Door** | Viewport renderer (`SVG` -> `Canvas2D + rbush` -> `WebGL2`) | `Lino-IR` mutates pure `(SceneGraph, ReviewPin[])` state and never emits DOM nodes, vertex buffers, or shaders. |
| **Two-Way Door** | Active student weights (`Qwen3-1.7B` vs. `Qwen3-4B`) and offset solver (`miter-clamped` vs. `clipper2-js`) | Isolated behind `AdkModelRouter` and pure engine functions. |

### Steelmanned Alternatives & Quantified Crossover Thresholds

| Option | Termination & Safety | Token / Latency Profile | Ecosystem & Decoding Fit | Crossover Threshold (When It Beats Option A) |
| :--- | :--- | :--- | :--- | :--- |
| **A. Chosen: `Lino-IR` JSON v1.0.0 wire + lossless `Lino-S` receipt & Phase-2 RFC** | Strictly bounded non-Turing AST; zero `eval`/loops/FS/net. | Prompt `P99=344` tok; ground-truth minified JSON `P50=54 / P90=74 / P99=87` tok. | Native fit for `Qwen3` JSON pretraining, `response_format: json_object`, and XGrammar. | **Default v1 winner** — zero risk to upcoming GPU QLoRA run and immediate readability via `Lino-S` receipts. |
| **B. Raw S-expression wire emitted directly by `Qwen3`** | Same non-Turing AST once parsed with bounded parser. | Example `eval_0036`: `196` chars vs. `288` chars JSON (`-31.9%` chars; BPE savings unmeasured). | Requires custom GBNF/CFG grammar; fights JSON pretraining priors. | **Flips to winner ONLY if** Gate 0 Qwen3 BPE saves **`>= 20%`** P90 output tokens **AND** Phase-2 2×2 ablation cuts decode-stage P95 **`>= 20%`** (`p < 0.01`) with non-inferior exec match (`Δexec >= 0 pp`, 95% CI LB `>= -2.0 pp`) and `>= 95%` schema validity. |
| **C. Turing-complete JS/WASM CAD macro sandbox generated by LLM** | Unbounded runtime without Worker fuel/memory watchdog; high injection surface. | High token overhead for boilerplate loops and error handling; frequent hallucinated APIs. | Weak constrained decoding; hard to diff for non-CAD reviewers. | **Flips to winner ONLY if** **`> 30%`** of audited real AEC workflows strictly require loops, recursion, or parametric constraint solvers (deployed inside isolated Worker with hard fuel/RAM limits). |
| **D. Direct LLM SVG / WebGL vertex generation** | Destroys semantic layer/entity/OSNAP/DXF structure; invalid paths easy to emit. | Inflates output **`10–100×`** (hundreds/thousands of vertices per edit). | Unusable for CAD precision editing or audit diffs. | **Never wins for CAD drafting/review** — disqualified structurally. |

---

## 3. Canonical `Lino-IR v1.0.0` Wire Grammar & Type System (`/tl` + `/swe`)

### Canonical State Tuple

All `Lino-IR` batches operate on the immutable state tuple **`(SceneGraph, ReviewPin[])`** defined in [`src/types/cad.ts`](../src/types/cad.ts) (mirrored in `ml/lino_ml/engine.py`). Calling this state `CadScene` is deprecated; use `(SceneGraph, ReviewPin[])` consistently across specs and code.

### Untrusted `<SCENE_DATA>` Context Format

The model never receives raw `.dwg` binaries or vertex arrays. [`src/engine/sceneDigest.ts`](../src/engine/sceneDigest.ts) emits a sanitized, bounded digest fenced strictly as untrusted data:

```text
<SCENE_DATA>
file=house-plan.dwg units=m n=42 bbox=[-18,-12,18,12]
layers=A-WALL(A-WALL,vis,n=16);HATCH(HATCH,vis,n=8)
sel=e-4:LWPOLYLINE@A-WALL
pins=open:2/total:3 ids:[1,2,3]
</SCENE_DATA>
```

### Batch Envelope (`schema/lino-dsl.v1.json`)

| Field | Type | Required | Constraint |
| :--- | :--- | :---: | :--- |
| `schema_version` | `string` (const) | Yes | `"1.0.0"` |
| `pack` | `enum` | Yes | `"drafting" \| "redline" \| "site_massing" \| "forma_analysis" \| "abstain"` |
| `intent_summary` | `string` | Yes | `<= 200` chars; factual, concise summary |
| `confidence` | `number` | Yes | `[0, 1]` finite |
| `abstain_reason` | `string \| null` | Yes | `<= 200` chars when `pack === "abstain"`, else `null` |
| `commands` | `array` | Yes | `0..20` tool calls (`0` when `pack === "abstain"`) |

- **Active v1 packs:** `drafting` (9 tools), `redline` (5 tools), `abstain` (0 tools).
- **Phase-2 stubbed packs (`status: "todo"`, fail closed):** `site_massing` (`set_site_boundary`, `add_building_mass`, `set_setback`, `compute_site_metrics`) and `forma_analysis` (`run_solar_proxy`, `run_noise_buffer`, `run_wind_corridor`, `run_utility_clash`).

### Complete 14-Tool Active Reference

| Pack | Tool | Arguments & Types | Side-Effect Class |
| :--- | :--- | :--- | :--- |
| `drafting` | `select_entities` | `{layers?: string[], types?: EntityType[], minLength?: number, maxLength?: number, textContains?: string}` | Read-only (query) |
| `drafting` | `add_line` | `{p1: Point2D, p2: Point2D, layer: string, dashed?: boolean}` | Additive |
| `drafting` | `add_rect` | `{x1: number, y1: number, x2: number, y2: number, layer: string}` | Additive |
| `drafting` | `add_polyline` | `{points: Point2D[] (>=2, <=256), closed: boolean, layer: string}` | Additive |
| `drafting` | `add_circle` | `{center: Point2D, radius: number (>0), layer: string}` | Additive |
| `drafting` | `offset_entities` | `{selector: {entityIds?, layer?, types?}, distance: number (>0), direction: "outward"\|"inward"\|"left"\|"right", targetLayer?: string}` | Additive |
| `drafting` | `transform_entities` | `{entityIds: string[] (>=1), dx?: number, dy?: number, scale?: number (>0, <=1000)}` | Mutating |
| `drafting` | `set_layer_state` | `{layers: string[] (>=1), visible?: boolean, locked?: boolean, colorLight?: string, colorDark?: string}` | Mutating *(unlock = HITL in v1.0.1)* |
| `drafting` | `delete_entities` | `{entityIds: string[] (>=1)}` | **Destructive (HITL)** |
| `redline` | `add_review_pin` | `{x: number, y: number, text: string (<=200), priority: "high"\|"medium"\|"info", author?: string}` | Additive |
| `redline` | `update_pin_status` | `{pinNumbers: int[] (>=1), resolved: boolean}` | Mutating |
| `redline` | `delete_pins` | `{pinNumbers: int[] (>=1)}` | **Destructive (HITL)** |
| `redline` | `summarize_pins` | `{onlyOpen?: boolean, groupByPriority?: boolean}` | Read-only (query) |
| `redline` | `prepare_export` | `{format: "pdf"\|"svg"\|"dxf", includePins: boolean, hideLayers?: string[]}` | **Export (HITL; `required: true` in schema, UI/prompt convention defaults `false`)** |

### Static DoS & Precision Limits (`DSL_LIMITS`)

| Limit Key | Value | Purpose |
| :--- | ---: | :--- |
| `maxCommandsPerBatch` | `20` | Bounds batch length & decode tokens |
| `maxCoordAbs` | `1,000,000` | Prevents float overflow / rendering collapse |
| `minLineLength` | `0.0001` | Rejects degenerate zero-length geometry |
| `maxPromptTokensBudget` | `600` | Pre-call WebGPU context guard (measured P99 = `344`) |
| `maxTextLength` | `200` | Bounds summaries, abstain reasons, and pin notes |
| `maxPointsPerPolyline` | `256` | Prevents memory/vertex DoS per primitive |
| `maxIdsPerCommand` | `100` | Bounds ID list checks & receipt size |
| `maxDigestLayers` | `32` | Caps `<SCENE_DATA>` layer list length |
| `maxDigestPins` | `50` | Caps `<SCENE_DATA>` pin ID list length |
| `maxScale` | `1,000` | Caps per-op uniform scale multiplier |
| `maxLayerNameLength` | `64` | Bounds layer identifier length |

---

## 4. Operational Semantics, Cross-Runtime Determinism & Hardening Backlog (`/tl` + `/swe`)

This section cleanly distinguishes **shipped v1.0.0 runtime behavior** (frozen during Colab QLoRA evaluation) from **mandatory hardening invariants** queued for `v1.0.1` / `v1.1` in [`docs/TODO.md`](TODO.md):

1. **Snapshot Validation (`v1.0.0` today) vs. Sequential State-Threaded Validation (`v1.1`):**
   - *Today (`src/engine/validator.ts:216-218`):* `entityMap`, `layerById`, and `pinNumbers` are snapshotted **once** before command index `0`. `select_entities` writes to an output register `selectedIds` that no downstream command in the same batch can consume. Consequently, `add_line(layer:"NEW") -> set_layer_state(["NEW"])` fails validation, `set_layer_state(locked:true) -> delete_entities` bypasses lock checking, and `delete_entities(["e1"]) -> transform_entities(["e1"])` silently no-ops.
   - *Hardening spec (`v1.1`):* Switch to **sequential state-threaded validation** tracking virtual created/deleted IDs, layers, and lock states step by step, plus optional **bounded non-Turing symbolic registers** (`$selected`, `$created[i]`) resolved strictly within the current batch with zero loops, conditionals, or persistent variables.
2. **Monotonic State-Owned Counters (`v1.0.1`):**
   - *Today (`src/App.tsx:232`, `src/adk/harness.ts:406,475`):* Callers pass `startCounter: scene.entities.length + 1`, so any `add -> delete -> add` sequence can collide on both `id` and DXF `handle` (`0x900 + N`).
   - *Hardening spec (`v1.0.1`):* Persist state-owned monotonic `nextEntitySeq` and `nextPinNumber` counters (never derived from `array.length`) so `(SceneGraph, ReviewPin[], LinoCommandBatch, seq)` yields deterministic, collision-free replay and undo-safe IDs.
3. **Copy-on-Write Atomic Rollback & Amplification Cap (`v1.0.1`):**
   - *Today (`src/engine/cadEngine.ts:437-494`, `ml/lino_ml/engine.py:287-336`):* 20 chained `offset_entities` commands targeting the same layer multiply entity count by `2^20 = 1,048,576×` (OOM); `add_circle(radius: 0.001)` passes validation then rounds via `round2(0.001) -> 0` (degenerate circle); and 20 chained `transform_entities(scale=1000)` calls can reach `10^60`, escaping `|coord| <= 1e6`.
   - *Hardening spec (`v1.0.1`):* Add `maxCreatedEntitiesPerBatch = 250` (and/or resolve `offset_entities` selectors against the pre-batch snapshot only) and `maxTotalSceneEntities = 50,000`. Run mandatory post-execution `validateSceneGraph()` + finite `|coord| <= 1e6` + `radius >= 0.01` assertions on the copy-on-write candidate state before commit; any violation rolls back atomically with zero partial mutation.
4. **Strict JSON Schema 2020-12 Artifact & `additionalProperties: false` (`v1.0.1`):**
   - *Today:* `schema/lino-dsl.v1.json` is a custom manifest (`limits`/`envelope`/`packs`), and `validator.ts` does not reject unknown extra object keys.
   - *Hardening spec (`v1.0.1`):* Generate a strict JSON Schema 2020-12 companion artifact with `"additionalProperties": false` on every envelope and tool arg object for WebLLM/XGrammar/Outlines constrained decoding and key-smuggling rejection.
5. **TS <-> Python Bit-Identity Contract (`v1.0.1`):**
   - *Today:* `cadEngine.ts:79` uses `Math.round` (half toward `+∞`) while `ml/lino_ml/engine.py:13` uses Python `round()` (banker's half-to-even), diverging on `.xx5`. Also `cadEngine.ts:602` preserves `prepare_export.hideLayers` order while `engine.py:424` calls `sorted()`.
   - *Hardening spec (`v1.0.1`):* Standardize on **round-half-away-from-zero** to `1e-2` and lexicographically **sorted** deduplicated `hideLayers` across both engines, gated by shared cross-runtime golden equivalence vectors.
6. **Complete Locked-Layer Coverage & Batch-Hash-Bound Confirmation Capability (`v1.0.1`):**
   - *Today:* `Layer.locked` blocks `delete_*` and `transform_*`, but `add_*` and `offset_entities.targetLayer` do not check locks, and `executeCommandBatch()` (`cadEngine.ts:256`) treats omitted `options.requireConfirmation` as falsy (fail-open).
   - *Hardening spec (`v1.0.1`):* Enforce unified `Layer.locked` + pack allowlist checks on **all** mutating and additive tools, gate `set_layer_state({locked: false})` behind HITL confirmation, invert the kernel default so confirmation is **always required**, and replace caller-forgeable `requireConfirmation: false` booleans with a **host-issued, batch-SHA-256-bound approval capability** verified centrally in `executeCommandBatch()` alongside negative authorization/bypass unit tests.

---

## 5. `Lino-S`: Lossless Bijective S-Expression Surface Notation (v1 Receipt / Phase-2 RFC) (`/tl` + `/sec` + `/sci`)

`Lino-S` is **not** a wire replacement in v1. It is a compact, human-scannable S-expression projection (`json_to_linos` <-> `linos_to_json`) used as a **read-only plan receipt** (Tier 2 disclosure in `AgentRail`) and as a **gated Phase-2 ablation candidate**. Unlike ad-hoc shorthand sketches, `Lino-S` preserves **every** required `Lino-IR v1.0.0` envelope field (`schema_version`, `pack`, `intent_summary`, `confidence`, `abstain_reason`, `commands`) and strictly separates calls `(...)` from lists `[...]`.

### Formal EBNF Grammar

```ebnf
batch      ::= "(" "batch" ":v" string ":pack" pack-sym ":intent" string
                   ":conf" number ":abstain" nullable-str command* ")"
pack-sym   ::= "drafting" | "redline" | "site_massing" | "forma_analysis" | "abstain"
command    ::= "(" tool-sym kw-arg* ")"
kw-arg     ::= keyword value
value      ::= string | number | bool | "nil" | list | selector
list       ::= "[" (value (SP value)*)? "]"
point      ::= "[" number SP number "]"
selector   ::= "(" "sel" kw-arg* ")"
nullable-str ::= string | "nil"
bool       ::= "true" | "false"
number     ::= "-"? ("0" | [1-9][0-9]*) ("." [0-9]+)?  (* finite fixed-decimal only; no exponent, -0, NaN, Infinity *)
string     ::= '"' json-escaped-utf8-char* '"'
keyword    ::= ":" [a-z][a-z0-9-]*
tool-sym   ::= [a-z][a-z0-9-]*
```

### Injective Symbol <-> `Lino-IR` Key Mapping

Because `Lino-IR v1.0.0` mixes `snake_case` envelope keys and `camelCase` argument keys, bijection requires an explicit 1:1 table (no heuristic casing conversions):

| Domain | `Lino-S` Symbol | `Lino-IR v1.0.0` JSON Key / Value |
| :--- | :--- | :--- |
| **Envelope** | `:v`, `:pack`, `:intent`, `:conf`, `:abstain` | `schema_version`, `pack`, `intent_summary`, `confidence`, `abstain_reason` (`nil` <-> `null`) |
| **Drafting Tools** | `select-entities`, `add-line`, `add-rect`, `add-polyline`, `add-circle`, `offset-entities`, `transform-entities`, `set-layer-state`, `delete-entities` | Exact `snake_case` equivalents in `schema/lino-dsl.v1.json` |
| **Redline Tools** | `add-review-pin`, `update-pin-status`, `delete-pins`, `summarize-pins`, `prepare-export` | Exact `snake_case` equivalents in `schema/lino-dsl.v1.json` |
| **Args (Non-Identical)** | `:min-length`, `:max-length`, `:text-contains`, `:entity-ids`, `:target-layer`, `:color-light`, `:color-dark`, `:pin-numbers`, `:only-open`, `:group-by-priority`, `:include-pins`, `:hide-layers` | `minLength`, `maxLength`, `textContains`, `entityIds`, `targetLayer`, `colorLight`, `colorDark`, `pinNumbers`, `onlyOpen`, `groupByPriority`, `includePins`, `hideLayers` |
| **Args (Identical)** | `:layers`, `:types`, `:p1`, `:p2`, `:layer`, `:dashed`, `:x1`, `:y1`, `:x2`, `:y2`, `:points`, `:closed`, `:center`, `:radius`, `:selector`, `:distance`, `:direction`, `:dx`, `:dy`, `:scale`, `:visible`, `:locked`, `:x`, `:y`, `:text`, `:priority`, `:author`, `:resolved`, `:format` | Same key name without leading `:` |

### Verified Side-by-Side Example (`golden_eval.jsonl`, `eval_0036`)

**Canonical Minified `Lino-IR v1.0.0` JSON** (`288` chars, `72` est. tokens @ 4 chars/tok):
```json
{"schema_version":"1.0.0","pack":"drafting","intent_summary":"Hide HATCH & add rect","confidence":0.81,"abstain_reason":null,"commands":[{"tool":"set_layer_state","args":{"layers":["HATCH"],"visible":false}},{"tool":"add_rect","args":{"x1":-26,"y1":-6,"x2":2,"y2":8,"layer":"BUILDING"}}]}
```

**Lossless Bijective `Lino-S`** (`196` chars, `49` est. tokens @ 4 chars/tok — **`-31.9%` characters** with zero lost fields):
```lisp
(batch :v "1.0.0" :pack drafting :intent "Hide HATCH & add rect" :conf 0.81 :abstain nil (set-layer-state :layers ["HATCH"] :visible false) (add-rect :x1 -26 :y1 -6 :x2 2 :y2 8 :layer "BUILDING"))
```

### Bijective Round-Trip Laws & Bounded Parser Contract

- **Round-Trip Invariant:** For all 150 rows of `ml/data/golden_eval.jsonl`:
  - `linos_to_json(json_to_linos(ir)) === canonical(ir)`
  - `json_to_linos(linos_to_json(s)) === canonical(s)`
- **Safe Non-Recursive Lexer/Parser Bounds:** Even before accepting `Lino-S` input in a future `/cmd ` power-user mode or Phase-2 wire run, the parser must be iterative (zero JS/Python call-stack recursion) and enforce `maxDepth <= 8`, `maxTokens <= 1024`, `maxBytes <= 8192`, strict JSON-escaped double-quoted strings (preventing untrusted DWG layer/pin text from forging parens or keywords), and zero partial mutations on any syntax error. All emitted display receipts pass through `redactPiiAndSecrets()`.

---

## 6. First-Principles Resource, Latency & Renderer Physics (1x vs. 10x) (`/tl` + `/sci`)

### Measured Token Quantiles (`ml/data/golden_eval.jsonl`, `n=150`, est. `ceil(chars/4)`)

| Series | `n` | P50 (tok) | P90 (tok) | P99 (tok) | Note |
| :--- | ---: | ---: | ---: | ---: | :--- |
| **Prompt (`system + <SCENE_DATA> + request`)** | 150 | **327** | **334** | **344** | Budget ceiling `600` (43% headroom for max-1 repair) |
| **`level1_rule_router` completion** | 150 | 52 | 54 | — | Abstention-skewed (misses 100% of `drafting_multi`) |
| **Ground-truth `expected_batch` (minified JSON-IR)** | 150 | **54** | **74** | **87** | True target output length (`max = 87` tok) |
| **Ground-truth `drafting_multi` slice only** | 23 | **85** | **87** | **87** | Multi-op baseline for Phase-2 `Lino-S` comparison |

### Stage-Level WebGPU Latency (`Qwen3-1.7B`, `~180 tok/s` prefill, `~28 tok/s` decode, `344` tok prompt + `12 ms` CPU)

| Percentile / Path | Output (tok) | Prefill (ms) | Decode (ms) | Single-Pass Total | With Max-1 Retry (Est.) | SLO Note (`<= 4.5 s` P95) |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| **Mean (`expected_batch`)** | 57.9 | 1,911 | 2,068 | **~3.99 s** | ~7.98 s | Under 4.5 s on average |
| **P50** | 54 | 1,911 | 1,929 | **~3.85 s** | ~7.70 s | Within SLO |
| **P90** | 74 | 1,911 | 2,643 | **~4.57 s** | ~9.13 s | Slightly over `4.5 s` |
| **P95** | 85 | 1,911 | 3,036 | **~4.96 s** | ~9.92 s | **+0.46 s over `4.5 s` goal** — motivates prompt trim / `Lino-S` Gate 0 |
| **P99** | 87 | 1,911 | 3,107 | **~5.03 s** | ~10.06 s | Bounded by `AbortController` timeouts below |

- **Timeout & Cascade Deadlines (`src/adk/router.ts`, `src/adk/harness.ts`):** WebGPU per-provider timeout **`20 s`** (aborting cleanly to Level-0/error on stall); Ollama & deferred gateway **`12 s`**; total router cascade deadline **`25 s`**.
- **Weight-Download Unit Cost (per 1,000 cold devices, one-time CacheStorage):** `Qwen3-1.7B` (`1.1 GB` = `1.1 TB` -> **`$0`** on zero-egress R2/HF Hub; **`~$99`** @ `$0.09/GB` metered CDN); `Qwen3-4B` (`2.4 GB` = `2.4 TB` -> **`$0`** on R2/HF Hub; **`~$216`** metered CDN).

### 1x vs. 10x Memory, VRAM, CPU Digest & Renderer Progression

| Scale / Tier | Viewport Renderer | CPU Digest / Validate (Est.) | Client RAM / DOM | GPU VRAM (Renderer) | WebGPU LLM VRAM | 8 GB / 16 GB Laptop Fit & Failure Policy |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| **1x (`<= 5,000` entities) — Live v1** | **SVG** | `~5 ms` digest / `~2 ms` validate | `~10 MB` DOM (`~1–2 KB`/node) | `0 MB` | `~1.45 GB` (`1.7B`) | Smooth on 8 GB unified memory (`OS+browser ~1.8–2.5 GB` + `1.45 GB` LLM); zero GPU context contention. |
| **Mid (`5,000–30,000` entities) — Two-Way Door** | **Canvas2D + `rbush` R-Tree** | `~15–40 ms` / `~10–25 ms` | `~20–60 MB` JS heap | `0 MB` | `~1.45 GB` (`1.7B`) / `~2.95 GB` (`4B`) | Intermediate upgrade triggered when entities `> 5,000` or pan/zoom `< 30 fps`. Keeps WebGPU free from WebGL VRAM eviction. |
| **10x (`> 30,000` entities) — Two-Way Door** | **WebGL2 Instanced (`LineSegments2`)** | `~50–120 ms` / `~30–80 ms` | `~40–90 MB` JS heap | `~100–300 MB` | `~1.45 GB` / `~2.95 GB` | Triggered only when Canvas2D `< 30 fps`. Requires `webglcontextlost` handler falling back cleanly to Canvas2D/SVG and `dispose()` coordination with `LinoAgentRuntime` on 8 GB machines. |

---

## 7. Scientific Method & Pre-Registered Phase-2 `Lino-S` Ablation Protocol (`/sci`)

1. **Freeze `Lino-IR v1.0.0` JSON for the Upcoming Hosted-GPU QLoRA Run:**
   - Do **not** switch wire syntax prior to establishing real `Qwen3-1.7B`/`4B` GPU baselines. Keeping JSON-IR preserves model JSON pretraining priors, constrained decoding (`response_format: json_object` / XGrammar), and continuity with zero-leakage `ml/data/golden_eval.jsonl` (`n=150`, 0% scene/prompt overlap, 2 held-out OOD templates).
2. **Lift-vs-Cost Evaluation Ladder (incl. Upper-Bound Ceiling):**
   - Benchmark strictly on identical `golden_eval.jsonl` (`n=150`): `level0_keyword` (`24.7% [18.5, 32.1]`) -> `level1_rule_router` (**`34.7% [27.5, 42.6]`**, measured) -> `Qwen3-1.7B` Run 1 (**`76.0% [68.6, 82.1]`**, `3` ep. / `297` steps, T4 CUDA; `drafting_multi = 39.1%`, silent wrong-geometry = `12.0%`) -> `Qwen3-1.7B` Run 2 (`target >= 80.0%`) -> `Qwen3-4B` QLoRA (`target >= 86.0%`) -> **Human Agreement Ceiling** *(est. `$0.20–$0.60/1k` calls; defines practical headroom before investing further tuning cycles)*.
3. **Measured `level1_rule_router` Failure Taxonomy (`98 / 150` Misses):**

| Failure Bucket | Count | % of Misses | Root Cause |
| :--- | ---: | ---: | :--- |
| `fa_phrasing_variant` | `47` | `48.0%` | Natural-language phrasing outside deterministic regex patterns |
| `fa_missing_rule_tool` | `28` | `28.6%` | Valid drafting/redline intent lacking a Level-1 keyword rule |
| `fa_multi_step` | `23` | `23.5%` | Multi-command `drafting_multi` batches (`0.0%` rule match today) |

4. **Gate 0 (Zero-GPU Pre-Registration Kill Switch):**
   - Run the actual `Qwen3` BPE tokenizer over minified `JSON-IR` vs. bijective `Lino-S` across all 150 `golden_eval.jsonl` rows **plus** a synthetic `5–20`-command stress slice (since current `golden_eval.jsonl` peaks at 2 commands).
   - **Abort Phase-2 wire training immediately** if `Lino-S` saves **`< 20%`** P90 BPE output tokens vs. minified `JSON-IR`.
5. **Controlled 2×2 Ablation (Only if Gate 0 Passes):**
   - Test `{JSON-IR, Lino-S} × {unconstrained, XGrammar/GBNF}` using the identical base checkpoint, seed, hyperparameters, and mechanically transpiled train/val/eval splits (zero manual target edits). Stratify by command count (`1`, `2`, `5–20`) and bucket `Lino-S` lexer/parser failures separately from semantic/argument failures.
6. **Symmetric Metrics, Power/MDE Sizing & Pilot Experiment Design:**
   - Primary metric: paired `verified_exec_success / N` (including max-1 repair attempts, abstentions, timeouts, and rollbacks identically across arms). Report **decode-stage P95** AND **end-to-end WebGPU P95** (repair-inclusive), schema validity %, `abstention_F1`, `repair_rate`, and seen vs. OOD slice deltas.
   - **Power / MDE Check (`-2.0 pp` Non-Inferiority):** At `n=150` with a conservative paired discordant rate `q ≈ 0.10`, `SE(Δ) ≈ sqrt(0.10 / 150) ≈ 2.6 pp` (`95% CI` half-width `≈ ±5.1 pp`). `n=150` is **underpowered** to certify `-2.0 pp` non-inferiority alone; expand the paired eval set to **`n >= 400–600`** before committing any Phase-2 wire-syntax switch.
   - **Adopt `Lino-S` on the wire ONLY if ALL hold:** (1) decode-stage P95 drops **`>= 20%`** (paired Wilcoxon `p < 0.01`), (2) `Δexec >= 0 pp` with paired bootstrap 95% CI LB **`>= -2.0 pp`** (on powered `n >= 400+` eval), (3) `Δschema_validity >= 0 pp` with zero OOD regression, and (4) `repair_rate` does not increase.
   - **Future Live-Log & Pilot Protocol:** Apply near-duplicate hashing (MinHash/normalized prompt) and strict **temporal train/eval splits** on future production logs; run pilot comparisons as **cluster-randomized (project/org-level)** or matched-control cohorts measuring **Week-1 vs. Week-2+** retention to separate novelty effects from durable lift.
7. **Post-QLoRA Confidence Calibration:**
   - Do not ship hardcoded `τ = 0.65` blindly on uncalibrated verbal `confidence` (`0.78–0.95` synthetic targets). Fit temperature/isotonic/Platt scaling (or sequence-logprob calibration) on `val.jsonl` after GPU training and verify ECE before locking production `τ`.

---

## 8. Security & Non-Turing-Completeness Threat Model (`/sec`)

```mermaid
flowchart LR
    Z1["Zone 1: Untrusted Inputs\n(.dwg text, filenames, user prompt)"] --> Z2["Zone 2: Sanitize & Guard\n(<SCENE_DATA> fence, L1/L2, PII scrub)"]
    Z2 --> Z3["Zone 3: Untrusted Model Output\n(Lino-IR JSON / future Lino-S)"]
    Z3 --> Z4["Zone 4: Trusted Fail-Closed Core\n(Strict Schema + Bounds + HITL + Atomic Kernel)"]
```

- **Guaranteed Termination & Resource Watchdogs:** Zero `eval`, loops, recursion, lambdas, conditionals, filesystem, or network primitives exist in `Lino-IR` or `Lino-S`. TS enforces `MAX_CREATED_ENTITIES_PER_BATCH = 250` **post-loop** (`src/engine/cadEngine.ts:614-679`); moving it mid-loop and mirroring in `ml/lino_ml/engine.py` are tracked P0 in [`TODO.md`](TODO.md). Binary `.dwg` WASM imports add a file-size & Worker execution timeout watchdog (always calling `dwg_free()`).
- **Injection, Key-Smuggling & Output Escaping:** Drawing text strips control/bidi chars (`\u202a–\u202e`, `\u2066–\u2069`), `<`/`>`, secrets, and override phrases before entering `<SCENE_DATA>`. Strict JSON Schema 2020-12 (`additionalProperties: false` in `v1.0.1`) blocks smuggled keys, `Lino-S` string escaping prevents forged parens/keywords in receipts, and **all untrusted drawing/pin strings are strictly XML/HTML/SVG-escaped** in viewport rendering and `.SVG`/`.PDF` exports.
- **Zero Raw CAD Egress, Origin Allowlists & CSP:** Raw `.dwg`/`.dxf` bytes never leave browser memory. Configure CSP `connect-src` allowlists strictly to pinned origins (`http://localhost:11434` / `127.0.0.1:11434` local Ollama, trusted weight host/R2 bucket, and consented deferred edge gateway).
- **Edge Gateway Quotas, Spend Caps & Circuit Breakers:** Deferred `cloudflare/worker.ts` (model-agnostic) has CORS allowlist (`403`), raw `.dwg`/`.dxf` rejection (`400`), and `max_tokens <= 512`; **open P0 hardening blockers** (length-leak in `timingSafeEqual`, unauth `GET /weights/:file`, byte-limit ordering, unbound `checkQuota`, upstream timeout) are tracked in [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md). Client `AdkCircuitBreaker` trips after **`2` consecutive transport faults** with a **`60 s` cooldown** and **`25 s` total cascade deadline**.
- **Fail-Closed Mutations & Capability-Bound HITL:** Destructive commands (`delete_entities`, `delete_pins`), exports (`prepare_export`, `required: true` in schema with UI/prompt default `false`), layer unlocks (`locked: false` in `v1.0.1`), and low-confidence plans require explicit human approval via a **batch-SHA-256-bound capability** in `v1.0.1` (tested with negative authZ/bypass tests), with zero partial mutations on rejection.
- **Allowlist Redaction, Retention TTL & 1-Click Wipeout:** Trace exports apply **allowlist-based field redaction** (scrubbing `author` PII, API keys, and emails), cap the local ring buffer at **`200` entries** with **`retentionTtlDays: 90`** in `schema/lino-trace.v1.json:9` *(zero auto-eviction code runs today)*, and `purgeWorkspaceData()` (`src/adk/harness.ts:487`, UI button wiring tracked P0 in [`UX_AND_ACCESSIBILITY.md`](UX_AND_ACCESSIBILITY.md)) clearing traces, cached WebGPU weights, and local workspace caches.

---

## 9. Non-Technical Stakeholder UX & 3-Tier Progressive Disclosure (`/uxd`)

The `~70–80%` non-CAD AEC majority must **never** be forced to read, memorize, or type S-expressions or JSON.

### 3-Tier Progressive Disclosure Hierarchy

| Tier | Surface | What Is Shown | Target Audience |
| :--- | :--- | :--- | :--- |
| **Tier 1 (Default)** | Chat bubble & HITL Confirmation Card | **Plain-English AEC impact summary** with concrete counts and targets (e.g., *"Offset 4 polylines on `A-WALL` outward by 3.0 m into `C-OFFSET`"*). | All stakeholders (PMs, reviewers, owners) |
| **Tier 2 (1-Click `"Inspect plan"`)** | Expandable receipt inside card/message | **Bijective `Lino-S` plan receipt** (1 scannable line per command, copyable for engineering audit trails). | Technical leads & CAD coordinators |
| **Tier 3 (Collapsed `ADK / Dev` drawer)** | Developer diagnostics drawer | **Raw `Lino-IR v1.0.0` JSON**, confidence score, step trace pills, circuit-breaker state, and `.jsonl` export. *(Optional `/cmd ` `Lino-S` composer prefix deferred to Phase 2.)* | ML engineers & power users |

### 5-State Receipt & Overflow Matrix

| State | Receipt Behavior |
| :--- | :--- |
| **1. Empty** | Clean `Auto (Local)` header, plain-English starter prompts, composer; zero syntax visible. |
| **2. Planning / Streaming** | `aria-live="polite"` status text (`"Planning…"` / WebGPU load progress); composer disabled to enforce single-flight runs. |
| **3. Compact (`1–2` ops)** | Tier 1 impact sentence + optional 1-click `"Inspect plan"` toggle expanding to 1–2 line `Lino-S`. |
| **4. High-Scale Overflow (`3–20` ops / `<= 100` IDs / `256` pts)** | Summarize counts and truncate lists cleanly (`e-1, e-2, … +98 more`, `"Show all 20 steps"`) so narrow `AgentRail` cards never overflow horizontally. |
| **5. Abstain / Validation Error** | **Preserve unsaved composer text** on blocked/error submits (do not clear unconditionally) and show inline recovery chips (e.g., *"Request unlock on locked layer"*, *"Pick target layer"*). |

### Agency, Provenance & Accessibility Bar

- **Provenance Trigger Badges:** Distinct badges on HITL confirmation cards for **`Destructive`**, **`External Export`** (*explicit notice: "Cannot be undone after download"*), and **`Low Confidence`**.
- **Visual Preview & Reversibility:** Highlight/ghost targeted entities on canvas before **Approve**; guarantee 1-click atomic batch **Undo** restoring the prior `(SceneGraph, ReviewPin[])` snapshot.
- **WCAG AA, Focus & Single-Primary-CTA Discipline:** Enforce **one primary CTA per focal region** (keeping secondary actions visually subdued) and **zero hover-only critical affordances** (every delete, inspect, undo, and cancel control works via click/touch/keyboard). Maintain `>= 4.5:1` text contrast across Light (**Drafting Paper**) and Dark (**Studio Slate**) themes; `>= 12px` monospace receipt font (upgrading current `10px` card text); visible `:focus-visible` rings, logical `Tab` order, and **return-focus-on-close**; `role="alertdialog"` wired with `aria-describedby`, **`Esc`-to-cancel**, safe initial focus on **Cancel**, destructive styling on delete **Approve**, and plain-English `aria-label` summaries so screen readers never narrate raw S-expression punctuation.
