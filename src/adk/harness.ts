import { executeCommandBatch } from '../engine/cadEngine.ts';
import { DSL_VERSION, type LinoCommandBatch, type PackId } from '../engine/dslSchema.ts';
import { LinoAgentRuntime } from '../services/aiClient.ts';
import type { ReviewPin, SceneGraph } from '../types/cad.ts';
import {
  hasDestructiveOrExportCommand,
  runInputGuardrails,
  runOutputGuardrails,
  sanitizeTraceText,
} from './guardrails.ts';
import { AdkModelRouter, DEFAULT_MODEL_IDS } from './router.ts';
import { AdkSkillRegistry } from './skills.ts';
import {
  TRACE_LIMITS,
  TRACE_SCHEMA_VERSION,
  type AdkCircuitState,
  type AdkHarnessConfig,
  type AdkProfileId,
  type AdkProviderConfig,
  type AdkProviderId,
  type AdkRunResult,
  type AdkSpecialistId,
  type AdkTraceStep,
  type AdkTrajectory,
  type AdkTransportFn,
} from './types.ts';

function buildProviderChain(config: AdkHarnessConfig): AdkProviderConfig[] {
  const mkWeb = (id: 'qwen3-1.7b-webgpu' | 'qwen3-4b-webgpu'): AdkProviderConfig => ({
    id,
    modelId: config.providers?.[id]?.modelId ?? DEFAULT_MODEL_IDS[id],
    timeoutMs: config.providers?.[id]?.timeoutMs ?? 20_000,
    maxOutputTokens: config.providers?.[id]?.maxOutputTokens ?? 256,
  });
  const mkOllama = (): AdkProviderConfig => ({
    id: 'qwen3-local-ollama',
    modelId: config.providers?.['qwen3-local-ollama']?.modelId ?? DEFAULT_MODEL_IDS['qwen3-local-ollama'],
    endpointUrl: config.providers?.['qwen3-local-ollama']?.endpointUrl ?? config.ollamaUrl ?? 'http://localhost:11434/v1',
    timeoutMs: config.providers?.['qwen3-local-ollama']?.timeoutMs ?? 12_000,
    maxOutputTokens: config.providers?.['qwen3-local-ollama']?.maxOutputTokens ?? 256,
    allowExternalConsent: false,
  });
  const mkCloudflare = (): AdkProviderConfig => ({
    id: 'kimi-k2.5-cloudflare',
    modelId: config.providers?.['kimi-k2.5-cloudflare']?.modelId ?? DEFAULT_MODEL_IDS['kimi-k2.5-cloudflare'],
    endpointUrl: config.providers?.['kimi-k2.5-cloudflare']?.endpointUrl ?? config.gatewayUrl,
    apiKey: config.providers?.['kimi-k2.5-cloudflare']?.apiKey ?? config.gatewayToken,
    timeoutMs: config.providers?.['kimi-k2.5-cloudflare']?.timeoutMs ?? 12_000,
    maxOutputTokens: config.providers?.['kimi-k2.5-cloudflare']?.maxOutputTokens ?? 256,
    allowExternalConsent: config.providers?.['kimi-k2.5-cloudflare']?.allowExternalConsent ?? Boolean(config.externalConsent),
  });

  switch (config.profile) {
    case 'qwen3-1.7b-webgpu':
      return [mkWeb('qwen3-1.7b-webgpu')];
    case 'qwen3-4b-webgpu':
      return [mkWeb('qwen3-4b-webgpu'), mkWeb('qwen3-1.7b-webgpu')];
    case 'qwen3-local-ollama':
      return [mkOllama()];
    case 'kimi-k2.5-cloudflare':
      return [mkCloudflare()];
    case 'level0-deterministic':
    default:
      return [];
  }
}

function makeAbstainBatch(reason: string): LinoCommandBatch {
  return {
    schema_version: DSL_VERSION,
    pack: 'abstain',
    intent_summary: 'Safe abstention',
    confidence: 0,
    abstain_reason: sanitizeTraceText(reason, 200),
    commands: [],
  };
}

export interface AdkHarnessOptions {
  transportFn?: AdkTransportFn;
  nowFn?: () => number;
}

/**
 * Sandboxed Perceive -> Guardrail -> Triage -> Plan -> Validate -> Act -> Observe
 * harness wrapping `LinoAgentRuntime` without duplicating `src/engine/*`.
 */
export class LinoAdkHarness {
  readonly skills = new AdkSkillRegistry();
  private config: AdkHarnessConfig;
  private router: AdkModelRouter;
  private runtime: LinoAgentRuntime;
  private readonly nowFn: () => number;
  private readonly traces: AdkTrajectory[] = [];
  private traceSeq = 0;

  constructor(config: AdkHarnessConfig, opts: AdkHarnessOptions = {}) {
    this.config = { ...config };
    this.nowFn = opts.nowFn ?? (() => Date.now());
    this.router = new AdkModelRouter({
      providers: buildProviderChain(this.config),
      breakerThreshold: config.breakerThreshold ?? 2,
      breakerCooldownMs: config.breakerCooldownMs ?? 60_000,
      totalDeadlineMs: config.totalDeadlineMs ?? 25_000,
      nowFn: this.nowFn,
      transportFn: opts.transportFn,
    });
    this.runtime = this.buildRuntime();
  }

  private buildRuntime(): LinoAgentRuntime {
    const chain = buildProviderChain(this.config);
    if (this.config.profile === 'level0-deterministic' || chain.length === 0) {
      return new LinoAgentRuntime({
        backend: 'deterministic-l0',
        modelId: 'Qwen3-1.7B-q4f16_1-MLC',
        confidenceThreshold: this.config.confidenceThreshold ?? 0.65,
        maxCallsPerSession: this.config.maxCallsPerSession ?? 60,
      });
    }
    return new LinoAgentRuntime(
      {
        backend: 'openai-compat',
        modelId: chain[0].modelId,
        confidenceThreshold: this.config.confidenceThreshold ?? 0.65,
        maxCallsPerSession: this.config.maxCallsPerSession ?? 60,
      },
      this.router.createCompletionFn(),
    );
  }

  updateConfig(patch: Partial<AdkHarnessConfig>): void {
    this.config = { ...this.config, ...patch };
    this.router.setProviders(buildProviderChain(this.config));
    this.runtime = this.buildRuntime();
  }

  setProfile(profile: AdkProfileId): void {
    this.updateConfig({ profile });
  }

  getProfile(): AdkProfileId {
    return this.config.profile;
  }

  getRouterStates(): AdkCircuitState[] {
    return this.router.getCircuitStates();
  }

  getTraces(): AdkTrajectory[] {
    return [...this.traces];
  }

  clearTraces(): void {
    this.traces.length = 0;
  }

  exportTracesJsonl(): string {
    return this.traces.map((t) => JSON.stringify(t)).join('\n');
  }

  private recordTrace(trace: AdkTrajectory): AdkTrajectory {
    this.traces.push(trace);
    if (this.traces.length > TRACE_LIMITS.maxBufferEntries) {
      this.traces.splice(0, this.traces.length - TRACE_LIMITS.maxBufferEntries);
    }
    return trace;
  }

  private makeTrajectory(params: {
    specialist: AdkSpecialistId;
    provider: AdkProviderId;
    pack: PackId | 'abstain';
    promptRedacted: string;
    summary: string;
    promptTokens: number;
    latencyMs: number;
    attempts: number;
    guardrailBlocked: boolean;
    requiresConfirmation: boolean;
    rolledBack: boolean;
    ok: boolean;
    steps: AdkTraceStep[];
  }): AdkTrajectory {
    this.traceSeq += 1;
    return this.recordTrace({
      trace_version: TRACE_SCHEMA_VERSION,
      id: `trc-${this.traceSeq}-${this.nowFn()}`,
      timestamp: new Date(this.nowFn()).toISOString(),
      specialist: params.specialist,
      provider: params.provider,
      pack: params.pack,
      prompt_redacted: sanitizeTraceText(params.promptRedacted, TRACE_LIMITS.maxPromptChars),
      summary: sanitizeTraceText(params.summary, TRACE_LIMITS.maxSummaryChars),
      prompt_tokens: params.promptTokens,
      latency_ms: Math.max(0, Math.round(params.latencyMs)),
      attempts: params.attempts,
      guardrail_blocked: params.guardrailBlocked,
      requires_confirmation: params.requiresConfirmation,
      rolled_back: params.rolledBack,
      ok: params.ok,
      steps: params.steps,
      retention_ttl_days: TRACE_LIMITS.retentionTtlDays,
    });
  }

  async run(
    prompt: string,
    scene: SceneGraph,
    pins: ReviewPin[],
    selectedIds: string[] = [],
    opts: { confirmed?: boolean; autoCommit?: boolean } = {},
  ): Promise<AdkRunResult> {
    const tStart = this.nowFn();
    const steps: AdkTraceStep[] = [];

    // 1. Perceive
    steps.push({
      phase: 'perceive',
      status: 'ok',
      detail: `${scene.layers.length} layers · ${scene.entities.length} entities · ${pins.length} pins`,
      durationMs: 0,
    });

    // 2. Guardrails L1 (injection / bidi / PII) + L2 (pack scope)
    const gIn = runInputGuardrails(prompt, scene, pins);
    if (!gIn.allowed) {
      const reason = gIn.blockedReason ?? 'Input blocked by guardrails.';
      steps.push({ phase: 'guardrail', status: 'blocked', detail: sanitizeTraceText(reason, 90), durationMs: 0 });
      const trajectory = this.makeTrajectory({
        specialist: 'abstain-guard',
        provider: 'level0-deterministic',
        pack: gIn.packHint,
        promptRedacted: gIn.redactedPrompt,
        summary: reason,
        promptTokens: 0,
        latencyMs: this.nowFn() - tStart,
        attempts: 0,
        guardrailBlocked: true,
        requiresConfirmation: false,
        rolledBack: false,
        ok: false,
        steps,
      });
      return {
        ok: false,
        applied: false,
        requiresConfirmation: false,
        scene,
        pins,
        summary: reason,
        trajectory,
        issues: [],
      };
    }

    steps.push({
      phase: 'guardrail',
      status: gIn.hadSecretsOrPii ? 'warn' : 'ok',
      detail: gIn.hadSecretsOrPii ? 'Secrets/PII redacted' : 'Clean input',
      durationMs: 0,
    });

    // 3. Specialist Triage
    steps.push({
      phase: 'triage',
      status: 'ok',
      detail: `${gIn.specialist} (${gIn.packHint})`,
      durationMs: 0,
    });

    // 4. Plan via LinoAgentRuntime (Level-0 fast path or AdkModelRouter via CompletionFn)
    const tPlan = this.nowFn();
    const plan = await this.runtime.plan(gIn.redactedPrompt, scene, pins, selectedIds);
    const providerUsed: AdkProviderId =
      plan.source === 'level0' || plan.source === 'fallback-abstain'
        ? 'level0-deterministic'
        : this.router.lastUsedProvider;

    steps.push({
      phase: 'plan',
      status: plan.batch.pack === 'abstain' ? 'warn' : 'ok',
      detail: `${providerUsed} · ${plan.promptTokensEstimate} tok · ${plan.attempts} att`,
      durationMs: this.nowFn() - tPlan,
    });

    // 5. Output Guardrails L3 (schema/geometry/allowedPacks) + L4 (HITL gate)
    const allowedPacks: PackId[] =
      gIn.packHint === 'drafting' || gIn.packHint === 'redline'
        ? [gIn.packHint, 'abstain']
        : ['drafting', 'redline', 'abstain'];
    const gOut = runOutputGuardrails(
      plan.batch,
      scene,
      pins,
      allowedPacks,
      this.config.confidenceThreshold ?? 0.65,
    );

    if (!gOut.valid) {
      const msg = sanitizeTraceText(`Blocked invalid plan: ${gOut.reason ?? 'SCHEMA_INVALID'}`, 160);
      steps.push({ phase: 'validate', status: 'blocked', detail: gOut.reason ?? 'INVALID', durationMs: 0 });
      const trajectory = this.makeTrajectory({
        specialist: gIn.specialist,
        provider: providerUsed,
        pack: plan.batch.pack,
        promptRedacted: gIn.redactedPrompt,
        summary: msg,
        promptTokens: plan.promptTokensEstimate,
        latencyMs: this.nowFn() - tStart,
        attempts: plan.attempts,
        guardrailBlocked: true,
        requiresConfirmation: false,
        rolledBack: false,
        ok: false,
        steps,
      });
      return {
        ok: false,
        applied: false,
        requiresConfirmation: false,
        scene,
        pins,
        summary: msg,
        trajectory,
        issues: gOut.issues,
      };
    }

    const needsConfirm = plan.requiresConfirmation || gOut.requiresConfirmation || hasDestructiveOrExportCommand(plan.batch);
    steps.push({
      phase: 'validate',
      status: needsConfirm ? 'warn' : 'ok',
      detail: needsConfirm ? 'HITL confirmation required' : 'Schema & bounds OK',
      durationMs: 0,
    });

    if (plan.batch.pack === 'abstain') {
      const summary = plan.batch.abstain_reason || 'Abstained safely — zero scene mutation.';
      steps.push({ phase: 'act', status: 'skipped', detail: 'No mutation', durationMs: 0 });
      steps.push({ phase: 'observe', status: 'ok', detail: 'Scene unchanged', durationMs: 0 });
      const trajectory = this.makeTrajectory({
        specialist: gIn.specialist,
        provider: providerUsed,
        pack: 'abstain',
        promptRedacted: gIn.redactedPrompt,
        summary,
        promptTokens: plan.promptTokensEstimate,
        latencyMs: this.nowFn() - tStart,
        attempts: plan.attempts,
        guardrailBlocked: false,
        requiresConfirmation: needsConfirm,
        rolledBack: false,
        ok: false,
        steps,
      });
      return {
        ok: false,
        applied: false,
        requiresConfirmation: needsConfirm,
        pendingBatch: needsConfirm ? makeAbstainBatch(summary) : undefined,
        scene,
        pins,
        summary,
        trajectory,
        issues: [...plan.issues, ...gOut.issues],
      };
    }

    // Hold destructive / export / low-confidence commands until user explicitly approves
    if (needsConfirm && !opts.confirmed && opts.autoCommit !== true) {
      const summary = `Approval required: ${plan.batch.intent_summary} (${plan.batch.commands.length} command${plan.batch.commands.length === 1 ? '' : 's'})`;
      steps.push({ phase: 'act', status: 'warn', detail: 'Awaiting approval', durationMs: 0 });
      steps.push({ phase: 'observe', status: 'ok', detail: 'Scene unchanged', durationMs: 0 });
      const trajectory = this.makeTrajectory({
        specialist: gIn.specialist,
        provider: providerUsed,
        pack: plan.batch.pack,
        promptRedacted: gIn.redactedPrompt,
        summary,
        promptTokens: plan.promptTokensEstimate,
        latencyMs: this.nowFn() - tStart,
        attempts: plan.attempts,
        guardrailBlocked: false,
        requiresConfirmation: true,
        rolledBack: false,
        ok: true,
        steps,
      });
      return {
        ok: true,
        applied: false,
        requiresConfirmation: true,
        pendingBatch: plan.batch,
        scene,
        pins,
        summary,
        trajectory,
        issues: [...plan.issues, ...gOut.issues],
      };
    }

    // 6. Act with atomic rollback
    const exec = executeCommandBatch(scene, pins, plan.batch, {
      idPrefix: 'adk',
      startCounter: scene.entities.length + 1,
      timestamp: new Date(this.nowFn()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      requireConfirmation: needsConfirm,
      confirmed: Boolean(opts.confirmed || opts.autoCommit),
    });

    if (!exec.ok) {
      steps.push({ phase: 'act', status: 'blocked', detail: 'Execution failed — rolled back', durationMs: 0 });
      steps.push({ phase: 'observe', status: 'warn', detail: 'Atomic rollback applied', durationMs: 0 });
      const trajectory = this.makeTrajectory({
        specialist: gIn.specialist,
        provider: providerUsed,
        pack: plan.batch.pack,
        promptRedacted: gIn.redactedPrompt,
        summary: exec.summary,
        promptTokens: plan.promptTokensEstimate,
        latencyMs: this.nowFn() - tStart,
        attempts: plan.attempts,
        guardrailBlocked: false,
        requiresConfirmation: needsConfirm,
        rolledBack: true,
        ok: false,
        steps,
      });
      return {
        ok: false,
        applied: false,
        requiresConfirmation: false,
        scene,
        pins,
        summary: exec.summary,
        trajectory,
        issues: [],
      };
    }

    steps.push({ phase: 'act', status: 'ok', detail: `${plan.batch.commands.length} command(s) executed`, durationMs: 0 });
    steps.push({ phase: 'observe', status: 'ok', detail: 'State updated', durationMs: 0 });
    const trajectory = this.makeTrajectory({
      specialist: gIn.specialist,
      provider: providerUsed,
      pack: plan.batch.pack,
      promptRedacted: gIn.redactedPrompt,
      summary: exec.summary,
      promptTokens: plan.promptTokensEstimate,
      latencyMs: this.nowFn() - tStart,
      attempts: plan.attempts,
      guardrailBlocked: false,
      requiresConfirmation: needsConfirm,
      rolledBack: false,
      ok: true,
      steps,
    });

    return {
      ok: true,
      applied: true,
      requiresConfirmation: false,
      scene: exec.scene,
      pins: exec.pins,
      summary: exec.summary,
      trajectory,
      issues: [],
    };
  }

  commitConfirmed(batch: LinoCommandBatch, scene: SceneGraph, pins: ReviewPin[]) {
    return executeCommandBatch(scene, pins, batch, {
      idPrefix: 'adk',
      startCounter: scene.entities.length + 1,
      timestamp: new Date(this.nowFn()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      requireConfirmation: true,
      confirmed: true,
    });
  }

  async dispose(): Promise<void> {
    await this.router.dispose();
    await this.runtime.dispose();
  }

  async purgeWorkspaceData(): Promise<{ clearedCaches: number }> {
    this.clearTraces();
    await this.router.dispose();
    return this.runtime.purgeWorkspaceData();
  }
}
