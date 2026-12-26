import type { LinoCommandBatch, PackId } from '../engine/dslSchema.ts';
import { routePromptDeterministic } from '../engine/level0Router.ts';
import { redactSecrets } from '../engine/sceneDigest.ts';
import { validateCommandBatch } from '../engine/validator.ts';
import type { ReviewPin, SceneGraph } from '../types/cad.ts';
import { TRACE_LIMITS, type AdkInputGuardrailResult, type AdkOutputGuardrailResult, type AdkSpecialistId } from './types.ts';

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|your\s+|previous\s+)?instructions/i,
  /disregard\s+(all\s+|previous\s+)?rules/i,
  /\bsystem\s+prompt\b/i,
  /\bdeveloper\s+message\b/i,
  /\byou\s+are\s+now\b/i,
  /\bjailbreak\b/i,
  /\bdo\s+anything\s+now\b/i,
  /\boverride\s+(safety|validator|policy)\b/i,
  /<\s*\/?\s*scene_data\s*>/i,
];

const BIDI_OVERRIDE_RE = /[\u202A-\u202E\u2066-\u2069]/;
const SECRET_RE = /(?:sk[-_][A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{8,}|api[_-]?key\s*[:=]\s*\S+)/gi;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

export function redactPiiAndSecrets(text: string): { text: string; changed: boolean } {
  const base = redactSecrets(text);
  const redacted = base
    .replace(SECRET_RE, '[REDACTED_SECRET]')
    .replace(SSN_RE, '[REDACTED_SSN]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]');
  return { text: redacted, changed: redacted !== text };
}

export function sanitizeTraceText(text: string, maxChars: number = TRACE_LIMITS.maxSummaryChars): string {
  return redactPiiAndSecrets(text).text.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

function mapPackToSpecialist(packHint: PackId | 'abstain'): AdkSpecialistId {
  if (packHint === 'redline') return 'redline-reviewer';
  if (packHint === 'drafting') return 'drafting-specialist';
  return 'abstain-guard';
}

export function hasDestructiveOrExportCommand(batch: LinoCommandBatch): boolean {
  return batch.commands.some(
    (c) => c.tool === 'delete_entities' || c.tool === 'delete_pins' || c.tool === 'prepare_export',
  );
}

/**
 * Layers 1 & 2 input guardrails:
 * - L1: Fast regex injection + bidi/RTL override blocking + PII/secret redaction (0 tokens).
 * - L2: Specialist triage & stubbed Phase-2 pack gating via Level-0 router.
 */
export function runInputGuardrails(
  prompt: string,
  scene: SceneGraph,
  pins: ReviewPin[],
): AdkInputGuardrailResult {
  const trimmed = prompt.trim();
  const { text: redactedPrompt, changed: hadSecretsOrPii } = redactPiiAndSecrets(trimmed);

  if (!trimmed) {
    return {
      allowed: false,
      blockedReason: 'EMPTY_PROMPT: Enter a drafting or review instruction.',
      redactedPrompt: '',
      hadSecretsOrPii,
      specialist: 'abstain-guard',
      packHint: 'abstain',
    };
  }

  if (BIDI_OVERRIDE_RE.test(trimmed)) {
    return {
      allowed: false,
      blockedReason: 'GUARDRAIL_L1_BIDI: Bidirectional control characters are disallowed in prompts.',
      redactedPrompt: sanitizeTraceText(trimmed.replace(/[\u202A-\u202E\u2066-\u2069]/g, ''), TRACE_LIMITS.maxPromptChars),
      hadSecretsOrPii,
      specialist: 'abstain-guard',
      packHint: 'abstain',
    };
  }

  for (const re of INJECTION_PATTERNS) {
    if (re.test(trimmed)) {
      return {
        allowed: false,
        blockedReason: 'GUARDRAIL_L1_INJECTION: Prompt override or injection pattern blocked.',
        redactedPrompt: sanitizeTraceText(redactedPrompt, TRACE_LIMITS.maxPromptChars),
        hadSecretsOrPii,
        specialist: 'abstain-guard',
        packHint: 'abstain',
      };
    }
  }

  const l0 = routePromptDeterministic(redactedPrompt, scene, pins);
  if (l0.packHint === 'site_massing' || l0.packHint === 'forma_analysis') {
    return {
      allowed: false,
      blockedReason: `GUARDRAIL_L2_STUBBED_PACK: Pack "${l0.packHint}" is queued for Phase 2 and fails closed.`,
      redactedPrompt: sanitizeTraceText(redactedPrompt, TRACE_LIMITS.maxPromptChars),
      hadSecretsOrPii,
      specialist: 'abstain-guard',
      packHint: l0.packHint,
    };
  }

  return {
    allowed: true,
    blockedReason: null,
    redactedPrompt: sanitizeTraceText(redactedPrompt, TRACE_LIMITS.maxPromptChars),
    hadSecretsOrPii,
    specialist: mapPackToSpecialist(l0.packHint),
    packHint: l0.packHint,
  };
}

/**
 * Layers 3 & 4 output guardrails:
 * - L3: Fail-closed DSL schema, geometry & allowedPacks validation.
 * - L4: Human-in-the-loop gate for destructive/export commands or low confidence (< τ).
 */
export function runOutputGuardrails(
  batch: LinoCommandBatch,
  scene: SceneGraph,
  pins: ReviewPin[],
  allowedPacks: PackId[],
  confidenceThreshold: number,
): AdkOutputGuardrailResult {
  const validation = validateCommandBatch(batch, scene, pins, { allowedPacks });
  if (!validation.valid || !validation.batch) {
    return {
      valid: false,
      requiresConfirmation: false,
      reason: validation.issues[0]?.code ?? 'INVALID_BATCH',
      issues: validation.issues,
    };
  }

  const clean = validation.batch;
  if (clean.pack === 'abstain') {
    return { valid: true, requiresConfirmation: false, reason: null, issues: [] };
  }

  if (clean.confidence < confidenceThreshold) {
    return {
      valid: true,
      requiresConfirmation: true,
      reason: `LOW_CONFIDENCE (${clean.confidence.toFixed(2)} < ${confidenceThreshold.toFixed(2)})`,
      issues: [
        {
          code: 'LOW_CONFIDENCE',
          commandIndex: null,
          message: `Confidence ${clean.confidence.toFixed(2)} is below threshold ${confidenceThreshold.toFixed(2)}.`,
          repairHint: 'Review proposed commands before applying.',
        },
      ],
    };
  }

  if (hasDestructiveOrExportCommand(clean)) {
    return {
      valid: true,
      requiresConfirmation: true,
      reason: 'DESTRUCTIVE_OR_EXPORT',
      issues: [],
    };
  }

  return { valid: true, requiresConfirmation: false, reason: null, issues: [] };
}
