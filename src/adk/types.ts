import type { LinoCommandBatch, PackId, ValidationIssue } from '../engine/dslSchema.ts';
import type { ReviewPin, SceneGraph } from '../types/cad.ts';

export const TRACE_SCHEMA_VERSION = '1.0.0';

export const TRACE_LIMITS = {
  maxBufferEntries: 200,
  maxPromptChars: 240,
  maxSummaryChars: 240,
  retentionTtlDays: 90,
} as const;

export const TRACE_PHASES = [
  'perceive',
  'guardrail',
  'triage',
  'plan',
  'validate',
  'act',
  'observe',
] as const;

export type AdkTracePhase = (typeof TRACE_PHASES)[number];

export const ADK_PROVIDERS = [
  'level0-deterministic',
  'qwen3-1.7b-webgpu',
  'qwen3-4b-webgpu',
  'qwen3-local-ollama',
  'kimi-k2.5-cloudflare',
] as const;

export type AdkProviderId = (typeof ADK_PROVIDERS)[number];

export const ADK_SPECIALISTS = [
  'drafting-specialist',
  'redline-reviewer',
  'abstain-guard',
] as const;

export type AdkSpecialistId = (typeof ADK_SPECIALISTS)[number];

export type AdkProfileId = AdkProviderId;

export interface AdkTraceStep {
  phase: AdkTracePhase;
  status: 'ok' | 'warn' | 'blocked' | 'skipped';
  detail: string;
  durationMs: number;
}

export interface AdkTrajectory {
  trace_version: string;
  id: string;
  timestamp: string;
  specialist: AdkSpecialistId;
  provider: AdkProviderId;
  pack: PackId | 'abstain';
  prompt_redacted: string;
  summary: string;
  prompt_tokens: number;
  latency_ms: number;
  attempts: number;
  guardrail_blocked: boolean;
  requires_confirmation: boolean;
  rolled_back: boolean;
  ok: boolean;
  steps: AdkTraceStep[];
  retention_ttl_days: number;
}

export interface AdkInputGuardrailResult {
  allowed: boolean;
  blockedReason: string | null;
  redactedPrompt: string;
  hadSecretsOrPii: boolean;
  specialist: AdkSpecialistId;
  packHint: PackId | 'abstain';
}

export interface AdkOutputGuardrailResult {
  valid: boolean;
  requiresConfirmation: boolean;
  reason: string | null;
  issues: ValidationIssue[];
}

export interface AdkCircuitState {
  provider: AdkProviderId;
  state: 'closed' | 'open' | 'half-open';
  failures: number;
  lastFailureMs: number;
  cooldownMs: number;
}

export interface AdkProviderConfig {
  id: AdkProviderId;
  modelId: string;
  endpointUrl?: string;
  apiKey?: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
  allowExternalConsent?: boolean;
}

export interface AdkHarnessConfig {
  profile: AdkProfileId;
  providers?: Partial<Record<AdkProviderId, Omit<AdkProviderConfig, 'id'>>>;
  gatewayUrl?: string;
  gatewayToken?: string;
  ollamaUrl?: string;
  externalConsent?: boolean;
  confidenceThreshold?: number;
  totalDeadlineMs?: number;
  maxCallsPerSession?: number;
  breakerThreshold?: number;
  breakerCooldownMs?: number;
}

export interface AdkRunResult {
  ok: boolean;
  applied: boolean;
  requiresConfirmation: boolean;
  pendingBatch?: LinoCommandBatch;
  scene: SceneGraph;
  pins: ReviewPin[];
  summary: string;
  trajectory: AdkTrajectory;
  issues: ValidationIssue[];
}

export interface AdkMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export type AdkTransportFn = (
  provider: AdkProviderConfig,
  messages: AdkMessage[],
  signal: AbortSignal,
) => Promise<string>;
