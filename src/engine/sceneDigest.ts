/**
 * Compact, sanitized SceneGraph digest builder for low-token browser WebGPU inference.
 * Strips raw vertex arrays, caps list lengths, scrubs PII/secrets, and neutralizes
 * prompt-injection text inside DWG layers/notes.
 */

import type { ReviewPin, SceneGraph } from '../types/cad.ts';
import { DSL_LIMITS, type SceneDigest } from './dslSchema.ts';

const ALLOWED_UNITS = new Set<'m' | 'mm' | 'ft'>(['m', 'mm', 'ft']);

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s+prompt/gi,
  /<\/?\s*scene_data\s*>/gi,
  /disregard\s+(the\s+)?rules/gi,
  /override\s+(system|developer)/gi,
  /reveal\s+(your\s+)?prompt/gi,
  /act\s+as\s+(a\s+)?(system|developer|admin)/gi,
];

const SECRET_PII_PATTERNS: readonly RegExp[] = [
  /\b(?:sk|pk|ghp|hf)_[A-Za-z0-9_\-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._\-]{10,}\b/gi,
  /[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g,
];

/** Scrub API keys, Bearer tokens, and emails from logs, error messages, and metadata. */
export function redactSecrets(raw: string): string {
  let out = String(raw ?? '');
  for (const pat of SECRET_PII_PATTERNS) {
    out = out.replace(pat, '[REDACTED]');
  }
  return out;
}

/**
 * Sanitize untrusted drawing text (filenames, layer names, entity text, pin authors/comments)
 * using control-char stripping, bidi/RTL override removal, secret scrubbing, and Unicode-safe slicing.
 */
export function sanitizeDrawingText(raw: string, maxLen = 80): string {
  let cleaned = String(raw ?? '')
    // Strip ASCII control chars and Unicode bidi override chars (Trojan Source / RTL spoofing)
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    // Strip XML/HTML delimiters so data cannot break <SCENE_DATA> fences
    .replace(/[<>]/g, '')
    .trim();

  cleaned = redactSecrets(cleaned);
  for (const pattern of INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, '[REDACTED]');
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  const codePoints = Array.from(cleaned);
  if (codePoints.length > maxLen) {
    return `${codePoints.slice(0, Math.max(0, maxLen - 3)).join('')}...`;
  }
  return cleaned;
}

export function buildSceneDigest(
  scene: SceneGraph,
  pins: ReviewPin[] = [],
  selectedEntityIds: string[] = [],
): SceneDigest {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const counts = new Map<string, number>();
  for (const ent of scene.entities) {
    counts.set(ent.layerId, (counts.get(ent.layerId) ?? 0) + 1);
    if (ent.points) {
      for (const p of ent.points) {
        if (Number.isFinite(p.x) && Number.isFinite(p.y)) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      }
    }
    if (ent.center && typeof ent.radius === 'number' && Number.isFinite(ent.radius)) {
      minX = Math.min(minX, ent.center.x - ent.radius);
      minY = Math.min(minY, ent.center.y - ent.radius);
      maxX = Math.max(maxX, ent.center.x + ent.radius);
      maxY = Math.max(maxY, ent.center.y + ent.radius);
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }

  const selectedSet = new Set(selectedEntityIds);
  const selectedEntities = scene.entities
    .filter((ent) => selectedSet.has(ent.id))
    .slice(0, 12)
    .map((ent) => ({
      id: sanitizeDrawingText(ent.id, 40),
      type: ent.type,
      layerId: sanitizeDrawingText(ent.layerId, 40),
    }));

  const units: 'm' | 'mm' | 'ft' = ALLOWED_UNITS.has(scene.units) ? scene.units : 'm';

  return {
    filename: sanitizeDrawingText(scene.filename, 64),
    units,
    extents: [
      Math.round(minX * 100) / 100,
      Math.round(minY * 100) / 100,
      Math.round(maxX * 100) / 100,
      Math.round(maxY * 100) / 100,
    ],
    totalEntities: scene.entities.length,
    layers: scene.layers.slice(0, DSL_LIMITS.maxDigestLayers).map((l) => ({
      id: sanitizeDrawingText(l.id, 40),
      name: sanitizeDrawingText(l.name, 48),
      visible: Boolean(l.visible),
      count: counts.get(l.id) ?? 0,
    })),
    selectedEntities,
    pins: {
      total: pins.length,
      open: pins.filter((p) => !p.resolved).length,
      numbers: pins
        .map((p) => p.number)
        .filter((n) => Number.isInteger(n))
        .sort((a, b) => a - b)
        .slice(0, DSL_LIMITS.maxDigestPins),
    },
  };
}

/** Format digest into ultra-compact delimited text strictly isolated as untrusted data. */
export function formatDigestForPrompt(digest: SceneDigest): string {
  const layerText = digest.layers
    .map((l) => `${l.id}(${l.name},${l.visible ? 'vis' : 'hid'},n=${l.count})`)
    .join(';');
  const selText =
    digest.selectedEntities.length > 0
      ? digest.selectedEntities.map((s) => `${s.id}:${s.type}@${s.layerId}`).join(',')
      : 'none';
  const pinNums = digest.pins.numbers.length > 0 ? digest.pins.numbers.join(',') : 'none';

  return [
    '<SCENE_DATA>',
    `file=${digest.filename} units=${digest.units} n=${digest.totalEntities} bbox=[${digest.extents.join(',')}]`,
    `layers=${layerText || 'none'}`,
    `sel=${selText}`,
    `pins=open:${digest.pins.open}/total:${digest.pins.total} ids:[${pinNums}]`,
    '</SCENE_DATA>',
  ].join('\n');
}
