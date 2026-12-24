/**
 * Lino Browser-First AI Command Runtime (Level-0 + WebLLM Qwen3-1.7B/4B + OpenAI-compat local).
 *
 * Security & Reliability Guarantees:
 * - Zero raw DWG bytes uploaded; only compact sanitized `SceneDigest` (< 600 tokens, hard-enforced).
 * - HTTPS / localhost allowlist on `endpointUrl`; `AbortSignal.timeout(30_000)` on HTTP calls.
 * - Single-flight WebLLM init mutex, `dispose()`, and `purgeWorkspaceData()` cache wipeout hook.
 * - Scoped `allowedPacks` passed into `validateCommandBatch`, `maxRetries` clamped to `[0, 1]`,
 *   per-session call cap, `confidenceThreshold` (`τ`) abstention gate, and `redactSecrets()` on errors.
 *
 * TODO (Phase 2 - Optional Managed Proxy):
 * Route hosted quota runs through `cloudflare/worker.ts` when user opts in.
 */

import type { ReviewPin, SceneGraph } from '../types/cad.ts';
import {
  DSL_LIMITS,
  DSL_VERSION,
  buildPackSystemPrompt,
  estimateTokens,
  type ActiveToolPackId,
  type LinoCommandBatch,
  type ValidationIssue,
} from '../engine/dslSchema.ts';
import { routePromptDeterministic } from '../engine/level0Router.ts';
import { buildSceneDigest, formatDigestForPrompt, redactSecrets } from '../engine/sceneDigest.ts';
import { validateCommandBatch } from '../engine/validator.ts';

export interface AiCommandRequest {
  prompt: string;
  layers: string[];
  selectedEntityIds: string[];
  units: string;
}

export async function translatePromptToMockAction(req: AiCommandRequest): Promise<string> {
  return `MOCK_INTENT:${req.prompt.toLowerCase()}`;
}

export interface LinoModelConfig {
  backend: 'deterministic-l0' | 'webllm' | 'openai-compat';
  modelId: 'Qwen3-1.7B-q4f16_1-MLC' | 'Qwen3-4B-q4f16_1-MLC' | string;
  /** Required only for `openai-compat` backend (HTTPS or localhost/127.0.0.1 only). */
  endpointUrl?: string;
  apiKey?: string;
  maxRetries?: number;
  timeoutMs?: number;
  maxCallsPerSession?: number;
  maxOutputTokens?: number;
  /** Abstain / require human confirmation if model confidence < τ (default 0.65). */
  confidenceThreshold?: number;
}

export type CompletionFn = (
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
) => Promise<string>;

export interface AgentPlanResponse {
  batch: LinoCommandBatch;
  source: 'level0' | 'webllm' | 'openai-compat' | 'fallback-abstain';
  promptTokensEstimate: number;
  attempts: number;
  issues: ValidationIssue[];
  requiresConfirmation: boolean;
}

interface WebLlmEngine {
  chat: {
    completions: {
      create: (opts: unknown) => Promise<{ choices: Array<{ message: { content: string } }> }>;
    };
  };
  unload?: () => Promise<void>;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_CALLS = 60;
const DEFAULT_MAX_OUTPUT_TOKENS = 256;
const DEFAULT_CONFIDENCE_TAU = 0.65;

function makeFallbackAbstain(reason: string): LinoCommandBatch {
  return {
    schema_version: DSL_VERSION,
    pack: 'abstain',
    intent_summary: 'Safe fallback abstention',
    confidence: 0,
    abstain_reason: redactSecrets(reason).slice(0, DSL_LIMITS.maxTextLength),
    commands: [],
  };
}

function validateEndpointUrl(raw: string): string {
  const parsed = new URL(raw);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error(`Disallowed endpoint scheme/host "${parsed.origin}". Use HTTPS or localhost.`);
  }
  return parsed.toString().replace(/\/$/, '');
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) return JSON.parse(fenced[1].trim());
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('Response did not contain a valid JSON object.');
  }
}

function hasDestructiveOrExport(batch: LinoCommandBatch): boolean {
  return batch.commands.some(
    (c) => c.tool === 'delete_entities' || c.tool === 'delete_pins' || c.tool === 'prepare_export',
  );
}

export class LinoAgentRuntime {
  private readonly config: Required<Pick<LinoModelConfig, 'maxRetries' | 'timeoutMs' | 'maxCallsPerSession' | 'maxOutputTokens' | 'confidenceThreshold'>> & LinoModelConfig;
  private readonly completionFn?: CompletionFn;
  private webLlmEngine: WebLlmEngine | null = null;
  private webLlmInitPromise: Promise<WebLlmEngine> | null = null;
  private sessionCalls = 0;

  constructor(config: LinoModelConfig, completionFn?: CompletionFn) {
    this.config = {
      ...config,
      maxRetries: Math.min(1, Math.max(0, Math.floor(config.maxRetries ?? 1))),
      timeoutMs: Math.max(1000, config.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      maxCallsPerSession: Math.max(1, config.maxCallsPerSession ?? DEFAULT_MAX_CALLS),
      maxOutputTokens: Math.min(512, Math.max(32, config.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS)),
      confidenceThreshold: Math.min(1, Math.max(0, config.confidenceThreshold ?? DEFAULT_CONFIDENCE_TAU)),
    };
    this.completionFn = completionFn;
  }

  private async ensureWebLlmEngine(): Promise<WebLlmEngine> {
    if (this.webLlmEngine) return this.webLlmEngine;
    if (!this.webLlmInitPromise) {
      // Single-flight mutex prevents duplicate concurrent model downloads/initializations.
      this.webLlmInitPromise = (async () => {
        const pkgName = '@mlc-ai/web-llm';
        const mod = (await import(/* @vite-ignore */ pkgName)) as {
          CreateMLCEngine: (modelId: string) => Promise<WebLlmEngine>;
        };
        const engine = await mod.CreateMLCEngine(this.config.modelId);
        this.webLlmEngine = engine;
        return engine;
      })().finally(() => {
        this.webLlmInitPromise = null;
      });
    }
    return this.webLlmInitPromise;
  }

  async dispose(): Promise<void> {
    if (this.webLlmEngine?.unload) {
      await this.webLlmEngine.unload();
    }
    this.webLlmEngine = null;
    this.webLlmInitPromise = null;
  }

  /** Wipe in-memory engine state and optional browser CacheStorage entries created by WebLLM. */
  async purgeWorkspaceData(): Promise<{ clearedCaches: number }> {
    await this.dispose();
    this.sessionCalls = 0;
    let clearedCaches = 0;
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      for (const k of keys) {
        if (/webllm|mlc|lino/i.test(k)) {
          const ok = await caches.delete(k);
          if (ok) clearedCaches += 1;
        }
      }
    }
    return { clearedCaches };
  }

  private async callModel(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  ): Promise<string> {
    if (this.sessionCalls >= this.config.maxCallsPerSession) {
      throw new Error(`Session call limit reached (${this.config.maxCallsPerSession}).`);
    }
    this.sessionCalls += 1;

    if (this.completionFn) {
      return this.completionFn(messages);
    }

    if (this.config.backend === 'webllm') {
      const engine = await this.ensureWebLlmEngine();
      const res = await engine.chat.completions.create({
        messages,
        temperature: 0,
        max_tokens: this.config.maxOutputTokens,
        response_format: { type: 'json_object' },
      });
      return res.choices[0]?.message?.content ?? '';
    }

    if (this.config.backend === 'openai-compat' && this.config.endpointUrl) {
      const safeBase = validateEndpointUrl(this.config.endpointUrl);
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.config.apiKey) headers.authorization = `Bearer ${this.config.apiKey}`;
      const res = await fetch(`${safeBase}/chat/completions`, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(this.config.timeoutMs),
        body: JSON.stringify({
          model: this.config.modelId,
          temperature: 0,
          max_tokens: this.config.maxOutputTokens,
          messages,
        }),
      });
      if (!res.ok) {
        throw new Error(`Model endpoint returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return data.choices?.[0]?.message?.content ?? '';
    }

    throw new Error(`Backend "${this.config.backend}" cannot invoke an LLM.`);
  }

  async plan(
    prompt: string,
    scene: SceneGraph,
    pins: ReviewPin[] = [],
    selectedEntityIds: string[] = [],
  ): Promise<AgentPlanResponse> {
    // Stage 1: Zero-token Level-0 deterministic pre-parser
    const l0 = routePromptDeterministic(prompt, scene, pins);
    let l0Issues: ValidationIssue[] = [];
    if (l0.handled && l0.batch) {
      const check = validateCommandBatch(l0.batch, scene, pins);
      if (check.valid && check.batch) {
        return {
          batch: check.batch,
          source: 'level0',
          promptTokensEstimate: 0,
          attempts: 0,
          issues: [],
          requiresConfirmation: hasDestructiveOrExport(check.batch),
        };
      }
      l0Issues = check.issues;
    }

    if (l0.packHint === 'abstain' || l0.packHint === 'site_massing' || l0.packHint === 'forma_analysis') {
      return {
        batch: makeFallbackAbstain(l0.reason || 'Insufficient domain signal for active packs.'),
        source: 'fallback-abstain',
        promptTokensEstimate: 0,
        attempts: 0,
        issues: l0Issues,
        requiresConfirmation: false,
      };
    }

    if (this.config.backend === 'deterministic-l0' && !this.completionFn) {
      return {
        batch: makeFallbackAbstain('Prompt requires local WebGPU model (Qwen3-1.7B/4B) or clearer coordinates.'),
        source: 'fallback-abstain',
        promptTokensEstimate: 0,
        attempts: 0,
        issues: l0Issues,
        requiresConfirmation: false,
      };
    }

    // Stage 2: Scoped pack prompt with hard pre-call token budget enforcement
    const pack: ActiveToolPackId = l0.packHint;
    const systemPrompt = buildPackSystemPrompt(pack);
    const digest = buildSceneDigest(scene, pins, selectedEntityIds);
    const userContent = `${formatDigestForPrompt(digest)}\nUSER_REQUEST: ${prompt.trim()}`;
    const promptTokensEstimate = estimateTokens(systemPrompt) + estimateTokens(userContent);

    if (promptTokensEstimate >= DSL_LIMITS.maxPromptTokensBudget) {
      return {
        batch: makeFallbackAbstain(
          `Prompt budget exceeded (${promptTokensEstimate} >= ${DSL_LIMITS.maxPromptTokensBudget} tokens). Shorten prompt or reduce selection.`,
        ),
        source: 'fallback-abstain',
        promptTokensEstimate,
        attempts: 0,
        issues: l0Issues,
        requiresConfirmation: false,
      };
    }

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ];

    const maxAttempts = 1 + this.config.maxRetries;
    let lastIssues: ValidationIssue[] = [...l0Issues];

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      let raw: string;
      try {
        raw = await this.callModel(messages);
      } catch (err) {
        return {
          batch: makeFallbackAbstain(`Model invocation failed: ${(err as Error).message}`),
          source: 'fallback-abstain',
          promptTokensEstimate,
          attempts: attempt,
          issues: lastIssues,
          requiresConfirmation: false,
        };
      }

      let parsed: unknown;
      try {
        parsed = extractJsonObject(raw);
      } catch (err) {
        lastIssues = [
          {
            code: 'JSON_PARSE_ERROR',
            commandIndex: null,
            message: redactSecrets((err as Error).message),
            repairHint: 'Return strictly valid JSON with no surrounding prose.',
          },
        ];
      }

      if (parsed !== undefined) {
        const validation = validateCommandBatch(parsed, scene, pins, {
          allowedPacks: [pack, 'abstain'],
        });
        if (validation.valid && validation.batch) {
          const validBatch = validation.batch;
          if (validBatch.pack !== 'abstain' && validBatch.confidence < this.config.confidenceThreshold) {
            return {
              batch: makeFallbackAbstain(
                `Low confidence (${validBatch.confidence.toFixed(2)} < ${this.config.confidenceThreshold.toFixed(2)}); confirm manually.`,
              ),
              source: 'fallback-abstain',
              promptTokensEstimate,
              attempts: attempt,
              issues: [
                {
                  code: 'LOW_CONFIDENCE',
                  commandIndex: null,
                  message: `Model confidence ${validBatch.confidence} fell below threshold τ=${this.config.confidenceThreshold}.`,
                  repairHint: 'Clarify coordinates, layer IDs, or pin numbers.',
                },
              ],
              requiresConfirmation: true,
            };
          }
          return {
            batch: validBatch,
            source: this.config.backend === 'openai-compat' ? 'openai-compat' : 'webllm',
            promptTokensEstimate,
            attempts: attempt,
            issues: [],
            requiresConfirmation: hasDestructiveOrExport(validBatch),
          };
        }
        lastIssues = validation.issues;
      }

      if (attempt < maxAttempts) {
        messages.push({ role: 'assistant', content: raw });
        messages.push({
          role: 'user',
          content: `VALIDATION_FAILED: ${JSON.stringify(lastIssues.slice(0, 4))}. Fix and return ONLY valid JSON.`,
        });
      }
    }

    return {
      batch: makeFallbackAbstain(`Validation failed after ${maxAttempts} attempt(s): ${lastIssues[0]?.code ?? 'INVALID'}`),
      source: 'fallback-abstain',
      promptTokensEstimate,
      attempts: maxAttempts,
      issues: lastIssues,
      requiresConfirmation: false,
    };
  }
}
