# Lino — UX Architecture & Accessibility Remediation

> **Scope:** Documents current workspace interaction patterns, concrete UX gaps discovered in `src/`, the target 3-tier disclosure model, and the live WCAG AA remediation backlog. All defects below are **open P0/P1 items** in live code, not yet fixed in this docs-only pass.

---

## 1. Current Workspace IA Splits Agent Entry Into Two Competing Inputs

Lino pairs a direct-manipulation 2D drafting canvas with a right-side `AgentRail` (`src/components/AgentRail.tsx`), but `src/App.tsx` (2,100 LOC) currently duplicates prompt entry and hides core transforms behind context menus:

| Area | Current Behavior (Verified Live) | Friction / Impact | Target Fix (`P0` / `P1`) |
| :--- | :--- | :--- | :--- |
| **Dual prompt inputs** | Bottom dock form (`src/App.tsx:1792-1806`) and `AgentRail` composer (`src/App.tsx:1860-1864`) bind the same `prompt` state. | Two visible submit boxes compete for attention in `Agent` mode. | **P0:** Single composer in `AgentRail`; collapse bottom dock to read-only selection/hint bar when rail is open. |
| **Competing primary CTAs** | Four simultaneous `.btn-primary` buttons (`src/App.tsx:1334,1522,1629,1806`). | Visual hierarchy flattens; reviewers miss the primary action. | **P1:** Limit `.btn-primary` to one focal action per active panel/modal. |
| **Hidden transforms** | `Offset Duplicate (+1.0 m)`, `Rotate 90°`, and `Mirror Horizontal` appear only inside right-click menu (`src/App.tsx:2072-2074`). | Touch/trackpad and keyboard users cannot discover core CAD transforms. | **P1:** Expose transform buttons in toolbar/inspector with keyboard shortcuts. |
| **Native browser prompts** | Text creation/edit calls `window.prompt()` (`src/App.tsx:870,1012,1908`). | Blocks event loop, breaks dark theme, lacks inline validation or `Esc` consistency. | **P1:** Replace with inline canvas text editor / accessible popover input. |
| **Dead `.DXF` export tile** | Export dialog renders a clickable `.DXF` button labeled `TODO` (`src/App.tsx:1846-1848`). | Invites dead-end clicks during live demos. | **P0:** Disable or clearly hide `.DXF` until AC1015 export ships; add explicit **Include Pins** toggle (`src/App.tsx:1629,1846` currently forces pins on). |

---

## 2. Five-State Interaction Matrix Exposes Open Resilience Gaps

| State | Expected Behavior | Live Code Reality & Gap |
| :--- | :--- | :--- |
| **1. Default `Auto (Local)`** | Calm `Lino Agent` header, starter prompts, collapsed `ADK / Dev` drawer. | Live in `AgentRail.tsx`. Missing composer draft preservation when switching modes/panels. |
| **2. Model Loading / Busy** | Live progress text via `initProgressCallback` (`aria-live="polite"`), disabled submit preventing duplicate requests. | **Open P0/P1:** `initProgressCallback` is not wired through `src/adk/router.ts` to `AgentRail`, leaving cold `~1.1 GB` WebGPU loads without granular % progress. |
| **3. Offline / Error / Blocked** | Clear actionable recovery message; **keep user's typed prompt** so they can edit and retry. | **Open P0:** `AgentRail.tsx:351` and `src/App.tsx:384` clear `prompt` unconditionally on submit even when blocked, errored, or timed out. |
| **4. Pending HITL Approval** | Inline `role="alertdialog"` card summarizing plain-English impact diff, canvas highlight preview, provenance badge (`Destructive` / `External Export` / `Low Confidence`), safe initial focus on **Cancel**, `Esc` to cancel, focus restored to composer. | **Open P0:** `AgentRail.tsx:270` renders `alertdialog` without `aria-describedby`, `Esc`-to-cancel, safe Cancel focus, or focus restoration; `src/services/aiClient.ts:343` drops low-confidence `validBatch` before HITL. |
| **5. Applied + 1-Click Undo** | Concise receipt summary; **Undo** offered only on the latest mutable turn, with high-entity-count overflow folding (`+N more entities`). | **Open P1:** `AgentRail.tsx:330-333` renders `Undo` on any receipt where `r.canUndo` is true; no truncation banner when `.dwg` hits the `15,000`-entity cap (`src/engine/dwgParser.ts:19`). |

---

## 3. Three-Tier Progressive Disclosure Keeps Non-CAD Reviewers Uncluttered

1. **Tier 0 — Default Reviewer / Drafter View:** `Auto (Local)` badge, natural-language prompt composer, plain-English **Approve / Cancel** cards, pin notes, single-click **Undo**, and clean sheet export. Zero schema jargon, zero raw JSON, zero token counts.
2. **Tier 1 — Inspectable Execution Receipt (`Lino-S` Target):** Collapsible single-line impact summary per turn (*"Offset 4 wall polylines +0.5 m on `A-WALL` · 4 entities created"*), optional world-coordinate target highlight on canvas, and deterministic diff before commit.
3. **Tier 2 — Collapsed `ADK / Dev` Drawer:** Runtime profile selector (`Auto Local`, `WebGPU`, `Ollama`, optional deferred gateway), endpoint URL + session Bearer token + consent checkbox, redacted trace viewer (`schema/lino-trace.v1.json`, cap `200`), and JSONL export / workspace purge trigger (`purgeWorkspaceData()` — **Open P0:** unwired in UI today).

---

## 4. WCAG 2.1 AA Audit Finds Systemic Contrast, Micro-Text, and Focus Defects

All contrast ratios below are computed from live hex tokens in [`src/index.css`](../src/index.css) using WCAG 2.1 relative luminance (`>= 4.5:1` required for normal text `< 18px` regular / `< 14px` bold):

| Defect Class | Location | Live Value / Behavior | WCAG 2.1 AA Violation | Required Remediation |
| :--- | :--- | :--- | :--- | :--- |
| **Light `--text-muted`** | `src/index.css:13` | `#94a3b8` on `#ffffff` (`2.56:1`) / `#f8fafc` (`2.45:1`) | Fails `4.5:1` normal text & `3.0:1` large/UI | Darken to `<= #64748b` (`4.76:1` on `#fff`) or `#475569` (`7.58:1`). |
| **Light `--signal-ok`** | `src/index.css:17` | `#10b981` on `#ffffff` (`2.54:1`) | Fails `4.5:1` & `3.0:1` | Use `#047857` (`5.48:1` on `#fff`) for foreground status text. |
| **Light `--signal-warn`** | `src/index.css:18` | `#d97706` on `#ffffff` (`3.19:1`) | Fails `4.5:1` normal text | Use `#b45309` (`5.02:1` on `#fff`) for foreground warning text. |
| **Dark `--text-muted`** | `src/index.css:35` | `#64748b` on `#0f1115` (`3.97:1`) / `#161a22` (`3.66:1`) | Fails `4.5:1` normal text | Lighten to `#94a3b8` (`7.37:1` on `#0f1115`) or `#8b9bb4`. |
| **Micro-text `< 12px`** | `src/index.css:338,385,412,496,763,801,911,941` | `9px`–`10px` labels/badges; `11px` buttons/inputs | Unreadable at arm's length on site laptops | Raise readable labels/receipts to `>= 12px` (`11px` floor only for CAD tick marks). |
| **Zero `:focus-visible`** | `src/index.css` (global) | `0` `:focus-visible` selectors present | Keyboard users lose focus location (`2.4.7`) | Add `outline: 2px solid var(--interactive-primary); outline-offset: 2px;` globally on `:focus-visible`. |
| **Alertdialog semantics** | `src/components/AgentRail.tsx:270` | `role="alertdialog"` without `aria-describedby`, `Esc`, safe focus, focus return | Fails `2.1.1` / `4.1.2` / safe-action UX | Bind `aria-describedby`, handle `Esc` as Cancel, focus Cancel on open, restore trigger focus on close. |
| **Export modal semantics** | `src/App.tsx:1840-1855` | Export overlay missing `role="dialog"` / `aria-modal="true"` / focus trap | Screen readers drift behind modal (`1.3.1` / `2.4.3`) | Wrap in accessible dialog with `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, and `Esc` close. |

---

## 5. Cross-Links

- P0/P1 requirement cutline: [`PRD_AND_FEASIBILITY.md`](PRD_AND_FEASIBILITY.md)
- Non-leading `n=5`/segment real-`.dwg` usability protocol: [`MARKET_AND_SEGMENTS.md`](MARKET_AND_SEGMENTS.md)
- Threat model & XSS/pin-leak protections: [`SECURITY_AND_PRIVACY.md`](SECURITY_AND_PRIVACY.md)
- `Lino-S` Tier-1 receipt format: [`LINO_DSL_SPEC.md`](LINO_DSL_SPEC.md)
