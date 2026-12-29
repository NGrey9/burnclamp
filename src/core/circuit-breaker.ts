import { redactText } from "./dlp-redactor.ts";
import {
  calculateTokenCost,
  formatMoney,
  parseUsdToMicroUsd,
  resolveModelPricing,
} from "./microcent-ledger.ts";
import type {
  BurnClampPolicy,
  CircuitEvaluation,
  CircuitFinding,
  TranscriptEvent,
} from "./types.ts";

export function parseTranscriptJsonl(jsonlText: string): TranscriptEvent[] {
  const events: TranscriptEvent[] = [];
  const lines = jsonlText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i]!.trim();
    if (!trimmed) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Invalid JSON on transcript line ${i + 1}: ${(err as Error).message}`);
    }
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw new Error(`Transcript line ${i + 1} must be a JSON object`);
    }
    const obj = raw as Record<string, unknown>;
    const usage = typeof obj["usage"] === "object" && obj["usage"] !== null
      ? (obj["usage"] as Record<string, unknown>)
      : obj;

    const timestamp = typeof obj["timestamp"] === "string" ? obj["timestamp"] : new Date(0).toISOString();
    const sessionId = typeof obj["sessionId"] === "string" ? obj["sessionId"] : "default-session";
    const model = typeof obj["model"] === "string" ? obj["model"] : "claude-sonnet-4-5";

    const inputTokens = Number(usage["inputTokens"] ?? usage["input_tokens"] ?? 0);
    const outputTokens = Number(usage["outputTokens"] ?? usage["output_tokens"] ?? 0);
    const cacheReadTokens = Number(usage["cacheReadTokens"] ?? usage["cache_read_input_tokens"] ?? 0);
    const cacheWriteTokens = Number(usage["cacheWriteTokens"] ?? usage["cache_creation_input_tokens"] ?? 0);

    events.push({
      timestamp,
      sessionId,
      projectTag: typeof obj["projectTag"] === "string" ? obj["projectTag"] : undefined,
      clientTag: typeof obj["clientTag"] === "string" ? obj["clientTag"] : undefined,
      model,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens,
      toolName: typeof obj["toolName"] === "string" ? obj["toolName"] : undefined,
      toolTarget: typeof obj["toolTarget"] === "string" ? obj["toolTarget"] : undefined,
      promptExcerpt: typeof obj["promptExcerpt"] === "string" ? obj["promptExcerpt"] : undefined,
      status: obj["status"] === "error" ? "error" : "ok",
    });
  }
  return events;
}

export interface PriorLedgerTotals {
  readonly dailyPriorMicroUsd?: bigint;
  readonly monthlyPriorMicroUsd?: bigint;
}

/**
 * Evaluates a stream of agent/LLM usage events against a BurnClampPolicy:
 * - Hard BigInt micro-USD caps (session / daily / monthly)
 * - 5-minute prompt-cache TTL cliff detector
 * - Repeated tool-call loop fuse (sliding window)
 * - Luhn / MOD-97 / API-key DLP redaction & optional trip gate
 * Returns deterministic exitCode: 0 (PASS/WARN) or 2 (TRIPPED).
 */
export function evaluateCircuit(
  events: readonly TranscriptEvent[],
  policy: BurnClampPolicy,
  prior: PriorLedgerTotals = {},
): CircuitEvaluation {
  const maxSessionMicro = parseUsdToMicroUsd(policy.budgets.maxSessionUsd);
  const maxDailyMicro = parseUsdToMicroUsd(policy.budgets.maxDailyUsd);
  const maxMonthlyMicro = parseUsdToMicroUsd(policy.budgets.maxMonthlyUsd);

  const findings: CircuitFinding[] = [];
  const sanitizedEvents: TranscriptEvent[] = [];

  let sessionMicroUsd = 0n;
  let cacheMissWasteMicroUsd = 0n;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalCacheReadTokens = 0;
  let totalCacheWriteTokens = 0;
  let dlpFindingsCount = 0;
  let toolCallCount = 0;

  let prevTimestampMs: number | null = null;
  let prevContextEstimate = 0;
  const toolWindow = new Map<string, number[]>();
  const reportedLoopKeys = new Set<string>();

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]!;
    const cost = calculateTokenCost(ev.model, {
      inputTokens: ev.inputTokens,
      outputTokens: ev.outputTokens,
      cacheReadTokens: ev.cacheReadTokens ?? 0,
      cacheWriteTokens: ev.cacheWriteTokens ?? 0,
    });

    sessionMicroUsd += cost.totalMicroUsd;
    totalInputTokens += ev.inputTokens;
    totalOutputTokens += ev.outputTokens;
    totalCacheReadTokens += ev.cacheReadTokens ?? 0;
    totalCacheWriteTokens += ev.cacheWriteTokens ?? 0;

    // 1. Prompt-cache TTL cliff detection (idle gap > cacheTtlSeconds followed by large uncached input re-ingest)
    const tsMs = Date.parse(ev.timestamp);
    const hasValidTs = Number.isFinite(tsMs);
    if (hasValidTs && prevTimestampMs !== null) {
      const gapSeconds = (tsMs - prevTimestampMs) / 1000;
      const pricing = resolveModelPricing(ev.model);
      const ttl = policy.loopFuse.cacheTtlSeconds > 0 ? policy.loopFuse.cacheTtlSeconds : pricing.cacheTtlSeconds;
      if (
        ttl > 0 &&
        gapSeconds > ttl &&
        prevContextEstimate >= policy.loopFuse.minContextTokensForCacheWarn &&
        ev.inputTokens >= policy.loopFuse.minContextTokensForCacheWarn &&
        (ev.cacheReadTokens ?? 0) === 0
      ) {
        // Waste = difference between uncached input rate and cached read rate on the re-ingested context
        const uncachedCost = calculateTokenCost(ev.model, { inputTokens: ev.inputTokens, outputTokens: 0 }).totalMicroUsd;
        const cachedCost = calculateTokenCost(ev.model, {
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: ev.inputTokens,
        }).totalMicroUsd;
        const waste = uncachedCost > cachedCost ? uncachedCost - cachedCost : 0n;
        cacheMissWasteMicroUsd += waste;
        findings.push({
          code: "CACHE_TTL_CLIFF_MISS",
          severity: "WARN",
          message: `Prompt cache expired after ${Math.round(gapSeconds)}s idle (> ${ttl}s TTL): re-ingested ${ev.inputTokens.toLocaleString("en-US")} uncached tokens (+${formatMoney(waste, policy.currency, policy.eurRateBps, 4)} avoidable waste).`,
          wastedMicroUsd: waste,
          eventIndex: i,
        });
      }
    }
    if (hasValidTs) {
      prevTimestampMs = tsMs;
    }
    prevContextEstimate = ev.inputTokens + (ev.cacheReadTokens ?? 0) + (ev.cacheWriteTokens ?? 0);

    // 2. Tool-call loop thrash fuse
    if (ev.toolName) {
      toolCallCount += 1;
      const key = `${ev.toolName}::${ev.toolTarget ?? "*"}`;
      const nowMs = hasValidTs ? tsMs : i * 1000;
      const windowMs = policy.loopFuse.windowSeconds * 1000;
      const bucket = (toolWindow.get(key) ?? []).filter((t) => nowMs - t <= windowMs);
      bucket.push(nowMs);
      toolWindow.set(key, bucket);

      if (bucket.length >= policy.loopFuse.maxIdenticalToolCalls && !reportedLoopKeys.has(key)) {
        reportedLoopKeys.add(key);
        findings.push({
          code: "LOOP_THRASH_DETECTED",
          severity: "CRITICAL",
          message: `Runaway loop detected: tool "${ev.toolName}" targeted "${ev.toolTarget ?? "*"}" ${bucket.length} times within ${policy.loopFuse.windowSeconds}s (limit: ${policy.loopFuse.maxIdenticalToolCalls}).`,
          eventIndex: i,
        });
      }
    }

    // 3. DLP redaction on prompt excerpts and tool targets
    let safeExcerpt = ev.promptExcerpt;
    let safeTarget = ev.toolTarget;
    if (policy.dlp.enabled) {
      const dlpOpts = {
        redactEmails: policy.dlp.redactEmails,
        redactPaymentCards: policy.dlp.redactPaymentCards,
        redactIbans: policy.dlp.redactIbans,
      };
      if (safeExcerpt) {
        const res = redactText(safeExcerpt, dlpOpts);
        safeExcerpt = res.redacted;
        if (!res.clean) {
          dlpFindingsCount += res.findings.length;
          findings.push({
            code: "DLP_SECRET_LEAK",
            severity: policy.dlp.tripOnSecretLeak ? "CRITICAL" : "WARN",
            message: `Redacted ${res.findings.length} secret/PII item(s) [${res.findings.map((f) => f.category).join(", ")}] in event #${i + 1} promptExcerpt.`,
            eventIndex: i,
          });
        }
      }
      if (safeTarget) {
        const res = redactText(safeTarget, dlpOpts);
        safeTarget = res.redacted;
        if (!res.clean) {
          dlpFindingsCount += res.findings.length;
          findings.push({
            code: "DLP_SECRET_LEAK",
            severity: policy.dlp.tripOnSecretLeak ? "CRITICAL" : "WARN",
            message: `Redacted ${res.findings.length} secret/PII item(s) [${res.findings.map((f) => f.category).join(", ")}] in event #${i + 1} toolTarget.`,
            eventIndex: i,
          });
        }
      }
    }

    sanitizedEvents.push({
      ...ev,
      projectTag: ev.projectTag ?? policy.projectTag,
      clientTag: ev.clientTag ?? policy.clientTag,
      toolTarget: safeTarget,
      promptExcerpt: safeExcerpt,
    });
  }

  // 4. Max tool calls per session check
  if (toolCallCount > policy.loopFuse.maxTotalToolCallsPerSession) {
    findings.push({
      code: "MAX_TOOL_CALLS_EXCEEDED",
      severity: "CRITICAL",
      message: `Session executed ${toolCallCount} tool calls (cap: ${policy.loopFuse.maxTotalToolCallsPerSession}).`,
    });
  }

  // 5. Hard BigInt spend caps (session / daily / monthly)
  const dailyMicroUsd = (prior.dailyPriorMicroUsd ?? 0n) + sessionMicroUsd;
  const monthlyMicroUsd = (prior.monthlyPriorMicroUsd ?? 0n) + sessionMicroUsd;

  if (sessionMicroUsd > maxSessionMicro) {
    findings.push({
      code: "SESSION_CAP_EXCEEDED",
      severity: "CRITICAL",
      message: `Session spend ${formatMoney(sessionMicroUsd, policy.currency, policy.eurRateBps)} exceeded hard cap ${formatMoney(maxSessionMicro, policy.currency, policy.eurRateBps)}.`,
    });
  } else if (maxSessionMicro > 0n && sessionMicroUsd * 100n >= maxSessionMicro * BigInt(policy.budgets.warnAtPercent)) {
    findings.push({
      code: "BUDGET_WARN_THRESHOLD",
      severity: "WARN",
      message: `Session spend ${formatMoney(sessionMicroUsd, policy.currency, policy.eurRateBps)} reached >= ${policy.budgets.warnAtPercent}% of cap ${formatMoney(maxSessionMicro, policy.currency, policy.eurRateBps)}.`,
    });
  }

  if (dailyMicroUsd > maxDailyMicro) {
    findings.push({
      code: "DAILY_CAP_EXCEEDED",
      severity: "CRITICAL",
      message: `Daily spend ${formatMoney(dailyMicroUsd, policy.currency, policy.eurRateBps)} exceeded hard cap ${formatMoney(maxDailyMicro, policy.currency, policy.eurRateBps)}.`,
    });
  }

  if (monthlyMicroUsd > maxMonthlyMicro) {
    findings.push({
      code: "MONTHLY_CAP_EXCEEDED",
      severity: "CRITICAL",
      message: `Monthly spend ${formatMoney(monthlyMicroUsd, policy.currency, policy.eurRateBps)} exceeded hard cap ${formatMoney(maxMonthlyMicro, policy.currency, policy.eurRateBps)}.`,
    });
  }

  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const hasWarn = findings.some((f) => f.severity === "WARN" || f.severity === "HIGH");

  return {
    verdict: hasCritical ? "TRIPPED" : hasWarn ? "WARN" : "PASS",
    exitCode: hasCritical ? 2 : 0,
    state: hasCritical ? "OPEN" : "CLOSED",
    policyProfile: policy.profile,
    eventCount: events.length,
    sessionMicroUsd,
    dailyMicroUsd,
    monthlyMicroUsd,
    cacheMissWasteMicroUsd,
    totalInputTokens,
    totalOutputTokens,
    totalCacheReadTokens,
    totalCacheWriteTokens,
    dlpFindingsCount,
    findings,
    sanitizedEvents,
  };
}
