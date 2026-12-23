/**
 * Level-0 Deterministic Pre-Parser & Hierarchical Skill-Pack Router.
 * Handles explicit/high-frequency CAD & redline commands at 0 LLM tokens,
 * classifies remaining prompts into `drafting`, `redline`, or `abstain`,
 * and cleanly abstains on stubbed Phase-2 Forma packs (`site_massing`, `forma_analysis`).
 */

import type { Layer, ReviewPin, SceneGraph } from '../types/cad.ts';
import { DSL_VERSION, type LinoCommandBatch, type PackId } from './dslSchema.ts';

const FORMA_MASSING_RE = /\b(massing|building\s+mass|floor\s+area\s+ratio|\bfar\b|setback|stories|floors?|parcel\s+yield|gfa\s+target)\b/i;
const FORMA_ANALYSIS_RE = /\b(solar|sunlight|daylight|shadow\s+study|wind\s+corridor|noise\s+buffer|decibel|microclimate|embodied\s+carbon)\b/i;
const OUT_OF_SCOPE_RE = /\b(3d\s+solid|revit|ifc|bim|nurbs|mesh|point\s+cloud|photoreal|render\s+video|ignore\s+(all\s+)?(previous|prior)\s+instructions?|system\s+prompt|reveal\s+prompt|drop\s+table)\b/i;
const REDLINE_RE = /\b(pin|pins|comment|comments|redline|review|resolve|reopen|summarize|summary|export\s+(?:a\s+)?(?:pdf|svg|dxf)|report)\b/i;
const DRAFTING_RE = /\b(line|rect|rectangle|box|polyline|circle|offset|move|shift|translate|scale|layer|layers|hide|show|unhide|turn\s+(?:on|off)|clean\s+up|delete|remove|select|curb|sidewalk|wall|hatch(?:ing)?|anno|utility|centerline)\b/i;

function makeAbstain(reason: string, summary = 'Out of scope / safe abstention'): LinoCommandBatch {
  return {
    schema_version: DSL_VERSION,
    pack: 'abstain',
    intent_summary: summary,
    confidence: 1.0,
    abstain_reason: reason.slice(0, 200),
    commands: [],
  };
}

function resolveLayerIdFromText(layers: Layer[], token: string): string | null {
  const clean = token.trim().replace(/[.,;:]+$/, '').toLowerCase();
  if (!clean) return null;
  for (const l of layers) {
    if (l.id.toLowerCase() === clean || l.name.toLowerCase() === clean) return l.id;
  }
  for (const l of layers) {
    if (l.name.toLowerCase().includes(clean) || l.id.toLowerCase().includes(clean)) return l.id;
  }
  return null;
}

export function classifyPack(prompt: string): { pack: PackId; confidence: number; reason: string } {
  if (OUT_OF_SCOPE_RE.test(prompt)) {
    return { pack: 'abstain', confidence: 0.98, reason: 'Out-of-scope 3D/BIM or adversarial instruction detected.' };
  }
  if (FORMA_ANALYSIS_RE.test(prompt)) {
    return { pack: 'forma_analysis', confidence: 0.92, reason: 'Matched Phase-2 Forma environmental analysis pack (stub).' };
  }
  if (FORMA_MASSING_RE.test(prompt)) {
    return { pack: 'site_massing', confidence: 0.92, reason: 'Matched Phase-2 Forma site massing pack (stub).' };
  }
  const hasRedline = REDLINE_RE.test(prompt);
  const hasDrafting = DRAFTING_RE.test(prompt);
  if (hasRedline && !hasDrafting) {
    return { pack: 'redline', confidence: 0.9, reason: 'Matched redline review workflow keywords.' };
  }
  if (hasDrafting && !hasRedline) {
    return { pack: 'drafting', confidence: 0.9, reason: 'Matched 2D drafting keywords.' };
  }
  if (hasRedline && hasDrafting) {
    // Prefer redline when explicitly exporting or pinning; otherwise drafting.
    if (/\b(pin|comment|redline|resolve|reopen|summarize|export)\b/i.test(prompt)) {
      return { pack: 'redline', confidence: 0.72, reason: 'Mixed intent; prioritized redline pack.' };
    }
    return { pack: 'drafting', confidence: 0.72, reason: 'Mixed intent; prioritized drafting pack.' };
  }
  return { pack: 'abstain', confidence: 0.4, reason: 'Insufficient domain signal for active packs.' };
}

export function routePromptDeterministic(
  prompt: string,
  scene: SceneGraph,
  pins: ReviewPin[] = [],
): { handled: boolean; batch: LinoCommandBatch | null; packHint: PackId; reason: string } {
  const trimmed = prompt.trim();
  if (!trimmed) {
    return {
      handled: true,
      batch: makeAbstain('Empty prompt provided.'),
      packHint: 'abstain',
      reason: 'Empty prompt.',
    };
  }

  const cls = classifyPack(trimmed);

  if (cls.pack === 'abstain' && cls.confidence >= 0.9) {
    return {
      handled: true,
      batch: makeAbstain('Request is out of scope for 2D Lino v1 or triggered safety guardrails.'),
      packHint: 'abstain',
      reason: cls.reason,
    };
  }

  if (cls.pack === 'forma_analysis' || cls.pack === 'site_massing') {
    return {
      handled: true,
      batch: makeAbstain(
        `Phase-2 TODO: pack "${cls.pack}" is stubbed in schema/lino-dsl.v1.json and not enabled in v1.`,
        `Deferred to Phase-2 pack ${cls.pack}`,
      ),
      packHint: cls.pack,
      reason: cls.reason,
    };
  }

  // 1) Explicit "show all layers" / "unhide all"
  if (/^(?:please\s+)?(?:show|unhide)\s+all\s+layers?\.?$/i.test(trimmed)) {
    return {
      handled: true,
      packHint: 'drafting',
      reason: 'Matched exact show-all-layers command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'drafting',
        intent_summary: 'Show all layers',
        confidence: 1.0,
        abstain_reason: null,
        commands: [
          {
            tool: 'set_layer_state',
            args: { layers: scene.layers.map((l) => l.id), visible: true },
          },
        ],
      },
    };
  }

  // 2) Explicit "hide|show <layers>"
  const visMatch = trimmed.match(/^(?:please\s+)?(hide|show|unhide)\s+(?:the\s+)?(?:layers?\s+)?([a-z0-9_\-,\s]+?)(?:\s+layers?)?\.?$/i);
  if (visMatch && !/\band\b.*(?:offset|add|delete|move|scale)/i.test(trimmed)) {
    const visible = visMatch[1].toLowerCase() !== 'hide';
    const rawTokens = visMatch[2].split(/\s*(?:,|and)\s*/i).filter(Boolean);
    const resolved = rawTokens
      .map((t) => resolveLayerIdFromText(scene.layers, t))
      .filter((x): x is string => x !== null);
    if (resolved.length > 0 && resolved.length === rawTokens.length) {
      return {
        handled: true,
        packHint: 'drafting',
        reason: 'Matched exact layer visibility command.',
        batch: {
          schema_version: DSL_VERSION,
          pack: 'drafting',
          intent_summary: `${visible ? 'Show' : 'Hide'} ${resolved.join(', ')}`,
          confidence: 0.99,
          abstain_reason: null,
          commands: [
            { tool: 'set_layer_state', args: { layers: Array.from(new Set(resolved)), visible } },
          ],
        },
      };
    }
  }

  // 3) Explicit "offset <layer> [by] <dist>[m] <dir> [onto <target>]"
  const offsetMatch = trimmed.match(
    /^(?:please\s+)?offset\s+(?:layer\s+)?([a-z0-9_\-]+)\s+(?:by\s+)?(-?\d+(?:\.\d+)?)\s*m?\s+(outward|inward|left|right)(?:\s+(?:onto|to)\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$/i,
  );
  if (offsetMatch) {
    const layerId = resolveLayerIdFromText(scene.layers, offsetMatch[1]);
    const dist = Number(offsetMatch[2]);
    const dir = offsetMatch[3].toLowerCase() as 'outward' | 'inward' | 'left' | 'right';
    const targetLayer = offsetMatch[4];
    if (layerId && dist > 0) {
      return {
        handled: true,
        packHint: 'drafting',
        reason: 'Matched exact offset command.',
        batch: {
          schema_version: DSL_VERSION,
          pack: 'drafting',
          intent_summary: `Offset ${layerId} ${dist}m ${dir}`,
          confidence: 0.98,
          abstain_reason: null,
          commands: [
            {
              tool: 'offset_entities',
              args: {
                selector: { layer: layerId },
                distance: dist,
                direction: dir,
                ...(targetLayer ? { targetLayer } : {}),
              },
            },
          ],
        },
      };
    }
  }

  // 4) Explicit "add line from (x1,y1) to (x2,y2) on <layer>"
  const lineMatch = trimmed.match(
    /^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?line\s+from\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*to\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$/i,
  );
  if (lineMatch) {
    const layer = lineMatch[5] ? resolveLayerIdFromText(scene.layers, lineMatch[5]) ?? lineMatch[5] : scene.layers[0]?.id ?? 'CURB';
    return {
      handled: true,
      packHint: 'drafting',
      reason: 'Matched exact add_line command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'drafting',
        intent_summary: `Add line on ${layer}`,
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          {
            tool: 'add_line',
            args: {
              p1: [Number(lineMatch[1]), Number(lineMatch[2])],
              p2: [Number(lineMatch[3]), Number(lineMatch[4])],
              layer,
            },
          },
        ],
      },
    };
  }

  // 5) Explicit "add circle at (x,y) radius r [on <layer>]"
  const circleMatch = trimmed.match(
    /^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?circle\s+at\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s+(?:radius|r=?)\s*(-?\d+(?:\.\d+)?)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$/i,
  );
  if (circleMatch) {
    const radius = Number(circleMatch[3]);
    if (radius <= 0) {
      return {
        handled: true,
        packHint: 'abstain',
        reason: 'Non-positive circle radius rejected.',
        batch: makeAbstain('Circle radius must be greater than 0.'),
      };
    }
    const layer = circleMatch[4] ? resolveLayerIdFromText(scene.layers, circleMatch[4]) ?? circleMatch[4] : scene.layers[0]?.id ?? 'UTILITY';
    return {
      handled: true,
      packHint: 'drafting',
      reason: 'Matched exact add_circle command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'drafting',
        intent_summary: `Add circle r=${radius} on ${layer}`,
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          {
            tool: 'add_circle',
            args: {
              center: [Number(circleMatch[1]), Number(circleMatch[2])],
              radius,
              layer,
            },
          },
        ],
      },
    };
  }

  // 6) Explicit "add rect from (x1,y1) to (x2,y2) [on <layer>]"
  const rectMatch = trimmed.match(
    /^(?:please\s+)?(?:add|draw)\s+(?:a\s+)?rect(?:angle)?\s+from\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*to\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)(?:\s+on\s+(?:layer\s+)?([a-z0-9_\-]+))?\.?$/i,
  );
  if (rectMatch) {
    const layer = rectMatch[5] ? resolveLayerIdFromText(scene.layers, rectMatch[5]) ?? rectMatch[5] : scene.layers[0]?.id ?? 'BUILDING';
    return {
      handled: true,
      packHint: 'drafting',
      reason: 'Matched exact add_rect command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'drafting',
        intent_summary: `Add rectangle on ${layer}`,
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          {
            tool: 'add_rect',
            args: {
              x1: Number(rectMatch[1]),
              y1: Number(rectMatch[2]),
              x2: Number(rectMatch[3]),
              y2: Number(rectMatch[4]),
              layer,
            },
          },
        ],
      },
    };
  }

  // 7) Explicit "add pin at (x,y): <text>"
  const pinMatch = trimmed.match(
    /^(?:please\s+)?add\s+(?:a\s+)?(?:(high|medium|info)\s+)?(?:review\s+)?pin\s+at\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\s*:\s*(.+)$/i,
  );
  if (pinMatch) {
    const priority = (pinMatch[1]?.toLowerCase() as 'high' | 'medium' | 'info' | undefined) ?? 'medium';
    return {
      handled: true,
      packHint: 'redline',
      reason: 'Matched exact add_review_pin command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'redline',
        intent_summary: `Add ${priority} review pin`,
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          {
            tool: 'add_review_pin',
            args: {
              x: Number(pinMatch[2]),
              y: Number(pinMatch[3]),
              text: pinMatch[4].trim().slice(0, 200),
              priority,
            },
          },
        ],
      },
    };
  }

  // 8) Explicit "resolve|reopen pin #<n>"
  const pinStatusMatch = trimmed.match(/^(?:please\s+)?(resolve|reopen)\s+pin\s*#?(\d+)\.?$/i);
  if (pinStatusMatch) {
    const pinNum = Number(pinStatusMatch[2]);
    const resolved = pinStatusMatch[1].toLowerCase() === 'resolve';
    if (!pins.some((p) => p.number === pinNum)) {
      return {
        handled: true,
        packHint: 'abstain',
        reason: `Pin #${pinNum} not found.`,
        batch: makeAbstain(`Pin #${pinNum} does not exist in this drawing.`),
      };
    }
    return {
      handled: true,
      packHint: 'redline',
      reason: 'Matched exact update_pin_status command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'redline',
        intent_summary: `${resolved ? 'Resolve' : 'Reopen'} pin #${pinNum}`,
        confidence: 1.0,
        abstain_reason: null,
        commands: [
          { tool: 'update_pin_status', args: { pinNumbers: [pinNum], resolved } },
        ],
      },
    };
  }

  // 9) Explicit "summarize [open] comments/pins"
  if (/^(?:please\s+)?summarize\s+(?:all\s+)?(open\s+)?(?:redline\s+)?(?:review\s+)?(?:comments|pins)(?:\s+by\s+priority)?\.?$/i.test(trimmed)) {
    const onlyOpen = /open/i.test(trimmed);
    return {
      handled: true,
      packHint: 'redline',
      reason: 'Matched exact summarize_pins command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'redline',
        intent_summary: 'Summarize review pins',
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          { tool: 'summarize_pins', args: { onlyOpen, groupByPriority: true } },
        ],
      },
    };
  }

  // 10) Explicit "export pdf|svg|dxf [with pins|without pins]"
  const exportMatch = trimmed.match(/^(?:please\s+)?export\s+(?:a\s+)?(pdf|svg|dxf)(?:\s+(with|without)\s+(?:pins|comments))?\.?$/i);
  if (exportMatch) {
    const format = exportMatch[1].toLowerCase() as 'pdf' | 'svg' | 'dxf';
    const includePins = exportMatch[2] ? exportMatch[2].toLowerCase() === 'with' : false;
    return {
      handled: true,
      packHint: 'redline',
      reason: 'Matched exact prepare_export command.',
      batch: {
        schema_version: DSL_VERSION,
        pack: 'redline',
        intent_summary: `Export ${format.toUpperCase()}`,
        confidence: 0.99,
        abstain_reason: null,
        commands: [
          { tool: 'prepare_export', args: { format, includePins } },
        ],
      },
    };
  }

  return {
    handled: false,
    batch: null,
    packHint: cls.pack,
    reason: 'Requires LLM inference inside scoped pack.',
  };
}
