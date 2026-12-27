# Lino — Branding & Go-To-Market (`GTM`)

## 1. Brand Identity & Voice

- **Name:** **Lino** — short, clean, architectural (referencing drawn linework).
- **Tagline (External, Zero Jargon):** *Drop a `.dwg`. Review, edit, export in under 2 minutes — 100% in your browser.*
- **Visual System:** Precision minimalism with two drafting-native themes:
  - **Drafting Paper (Light):** High-contrast ink on calm paper surface for daylight review and printing.
  - **Studio Slate (Dark):** Low-glare slate surface for prolonged drafting sessions.
- **Voice Rules:** Calm, factual, concise. Never expose compiler syntax (`Lino-IR` / `Lino-S` / JSON) or AI hype to default users.

---

## 2. Go-To-Market (3-Phase Rollout)

| Phase | Target Segment | Core Motion | Success Gate |
| :--- | :--- | :--- | :--- |
| **Phase 1: Wedge** | **S1** Design Reviewers & PMs | Self-serve static web app (`safadiyazan.github.io/lino/`); open a `.dwg`, pin comments, export commented `.PDF` | `< 2 min` median task completion; zero raw upload |
| **Phase 2: Team Loop** | **S1 + S2** + Light **S3** | Reviewers share commented `.PDF`/`.SVG` deliverables with owners & junior drafters; opt-in local `Qwen3` WebGPU/Ollama | `>= 80%` exec match (`>= 65%` per slice); `< 5%` undo rate |
| **Phase 3: Optional Managed Tier** | Privacy-aware teams wanting zero-setup fallback | Deploy optional edge gateway (`cloudflare/worker.ts`) + zero-egress R2 weight hosting; SSO/billing if validated | Willingness-to-pay confirmed in `n >= 10` team pilots |

---

## 3. Pricing Hypotheses *(Pending Validation)*

- **Individual / Local Core:** **`$0`** (static web app, local WASM `.dwg`, local WebGPU/Ollama, `.PDF`/`.SVG` export).
- **Team / Managed Tier *(Hypothesis)*:** Per-seat SaaS only for teams opting into managed edge fallback, shared review history, or SSO — never paywalling local-first viewing.

## 4. Distribution Channels
1. **Direct link sharing:** Static URL requires zero IT approval or installer.
2. **Open engineering credibility:** Public `schema/lino-dsl.v1.json`, reproducible `golden_eval.jsonl` benchmarks, and transparent Run 1 telemetry.
3. **AEC community demos:** Short side-by-side clips showing `.dwg` drop → plain-English redline → commented `.PDF` in `< 60 s`.
