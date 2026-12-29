export type CurrencyCode = "USD" | "EUR";

export type ProfileName = "solo" | "agency" | "compliance" | "ci-fleet";

export interface ModelPricing {
  readonly id: string;
  readonly provider: string;
  readonly displayName: string;
  readonly contextWindow: number;
  /** Cost per 1,000,000 input tokens in micro-USD (1 USD = 1_000_000n). */
  readonly inputPer1MMicroUsd: bigint;
  /** Cost per 1,000,000 output tokens in micro-USD. */
  readonly outputPer1MMicroUsd: bigint;
  /** Cost per 1,000,000 cached input read tokens in micro-USD. */
  readonly cacheReadPer1MMicroUsd: bigint;
  /** Cost per 1,000,000 cache creation/write tokens in micro-USD. */
  readonly cacheWritePer1MMicroUsd: bigint;
  /** Default prompt cache TTL in seconds (0 if provider has no explicit TTL). */
  readonly cacheTtlSeconds: number;
}

export interface TokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
}

export interface CostBreakdown {
  readonly modelId: string;
  readonly inputMicroUsd: bigint;
  readonly outputMicroUsd: bigint;
  readonly cacheReadMicroUsd: bigint;
  readonly cacheWriteMicroUsd: bigint;
  readonly totalMicroUsd: bigint;
}

export interface BurnClampPolicy {
  readonly schemaVersion: "1.0.0";
  readonly profile: ProfileName;
  readonly projectTag: string;
  readonly clientTag?: string;
  readonly currency: CurrencyCode;
  /** Fixed integer basis points (10000 = 1.0000 EUR/USD, e.g., 9200 = 0.9200). */
  readonly eurRateBps: number;
  readonly budgets: {
    readonly maxSessionUsd: string;
    readonly maxDailyUsd: string;
    readonly maxMonthlyUsd: string;
    readonly warnAtPercent: number;
  };
  readonly mcpXray: {
    readonly maxServerTokens: number;
    readonly maxTotalToolTokens: number;
    readonly maxSingleToolTokens: number;
    readonly allowedServers: readonly string[];
    readonly blockedServers: readonly string[];
  };
  readonly loopFuse: {
    readonly maxIdenticalToolCalls: number;
    readonly windowSeconds: number;
    readonly maxTotalToolCallsPerSession: number;
    readonly cacheTtlSeconds: number;
    readonly minContextTokensForCacheWarn: number;
  };
  readonly dlp: {
    readonly enabled: boolean;
    readonly tripOnSecretLeak: boolean;
    readonly redactEmails: boolean;
    readonly redactPaymentCards: boolean;
    readonly redactIbans: boolean;
  };
}

export interface TranscriptEvent {
  readonly timestamp: string;
  readonly sessionId: string;
  readonly projectTag?: string;
  readonly clientTag?: string;
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly toolName?: string;
  readonly toolTarget?: string;
  readonly promptExcerpt?: string;
  readonly status?: "ok" | "error";
}

export interface CircuitFinding {
  readonly code:
    | "SESSION_CAP_EXCEEDED"
    | "DAILY_CAP_EXCEEDED"
    | "MONTHLY_CAP_EXCEEDED"
    | "BUDGET_WARN_THRESHOLD"
    | "CACHE_TTL_CLIFF_MISS"
    | "LOOP_THRASH_DETECTED"
    | "MAX_TOOL_CALLS_EXCEEDED"
    | "DLP_SECRET_LEAK";
  readonly severity: "CRITICAL" | "HIGH" | "WARN";
  readonly message: string;
  readonly wastedMicroUsd?: bigint;
  readonly eventIndex?: number;
}

export interface CircuitEvaluation {
  readonly verdict: "PASS" | "WARN" | "TRIPPED";
  readonly exitCode: 0 | 2;
  readonly state: "CLOSED" | "OPEN";
  readonly policyProfile: ProfileName;
  readonly eventCount: number;
  readonly sessionMicroUsd: bigint;
  readonly dailyMicroUsd: bigint;
  readonly monthlyMicroUsd: bigint;
  readonly cacheMissWasteMicroUsd: bigint;
  readonly totalInputTokens: number;
  readonly totalOutputTokens: number;
  readonly totalCacheReadTokens: number;
  readonly totalCacheWriteTokens: number;
  readonly dlpFindingsCount: number;
  readonly findings: readonly CircuitFinding[];
  readonly sanitizedEvents: readonly TranscriptEvent[];
}

export interface McpToolSchema {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: Record<string, unknown>;
}

export interface McpServerAudit {
  readonly serverName: string;
  readonly source: "exact_schema" | "catalog_estimate" | "minimal_config";
  readonly toolCount: number;
  readonly estimatedTokens: number;
  readonly contextSharePercent: number;
  readonly monthlyWasteMicroUsd: bigint;
  readonly oversizedTools: readonly { readonly name: string; readonly tokens: number }[];
  readonly status: "OK" | "WARN" | "BLOATED" | "BLOCKED";
  readonly recommendation: string;
}

export interface McpXrayReport {
  readonly formatDetected: "claude_mcp_servers" | "vscode_servers" | "raw_tools_list";
  readonly modelId: string;
  readonly assumptions: {
    readonly turnsPerSession: number;
    readonly sessionsPerMonth: number;
    readonly uncachedTurnRatioPercent: number;
  };
  readonly totalServers: number;
  readonly totalTools: number;
  readonly totalUpfrontTokens: number;
  readonly contextWindowTokens: number;
  readonly contextSharePercent: number;
  readonly bloatScore: number;
  readonly monthlyOverheadMicroUsd: bigint;
  readonly projectedSavingsMicroUsd: bigint;
  readonly projectedSavingsPercent: number;
  readonly servers: readonly McpServerAudit[];
  readonly prunedConfig: Record<string, unknown>;
  readonly keptServers: readonly string[];
  readonly prunedServers: readonly string[];
}

export interface DlpMatch {
  readonly category:
    | "PAYMENT_CARD"
    | "IBAN"
    | "JWT"
    | "ANTHROPIC_KEY"
    | "OPENAI_KEY"
    | "AWS_ACCESS_KEY"
    | "GITHUB_TOKEN"
    | "STRIPE_KEY"
    | "SLACK_TOKEN"
    | "PRIVATE_KEY"
    | "DB_URI"
    | "AUTH_HEADER"
    | "EMAIL";
  readonly preview: string;
  readonly index: number;
}

export interface DlpResult {
  readonly redacted: string;
  readonly findings: readonly DlpMatch[];
  readonly clean: boolean;
}

export interface AuditChainEntry {
  readonly seq: number;
  readonly timestamp: string;
  readonly eventType: string;
  readonly sessionId: string;
  readonly projectTag: string;
  readonly clientTag: string;
  readonly model: string;
  readonly totalMicroUsd: string;
  readonly verdict: string;
  readonly payloadJson: string;
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface ChainVerificationResult {
  readonly valid: boolean;
  readonly entriesChecked: number;
  readonly brokenAtSeq: number | null;
  readonly reason: string;
}
