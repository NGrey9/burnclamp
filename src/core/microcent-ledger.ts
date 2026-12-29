import type { CostBreakdown, CurrencyCode, ModelPricing, TokenUsage } from "./types.ts";

/** 1 USD = 1,000,000 micro-USD (1e-6 USD). Zero IEEE-754 floating-point drift. */
export const MICRO_PER_USD = 1_000_000n;
const ONE_MILLION = 1_000_000n;
const HALF_MILLION = 500_000n;

/**
 * 32 real-world LLM model pricing rows (public list prices in micro-USD per 1M tokens).
 * Local self-hosted models (Ollama / vLLM) explicitly resolve to 0n.
 */
export const MODEL_PRICING_CATALOG: readonly ModelPricing[] = [
  // Anthropic Claude
  { id: "claude-opus-4-5", provider: "anthropic", displayName: "Claude Opus 4.5", contextWindow: 200_000, inputPer1MMicroUsd: 5_000_000n, outputPer1MMicroUsd: 25_000_000n, cacheReadPer1MMicroUsd: 500_000n, cacheWritePer1MMicroUsd: 6_250_000n, cacheTtlSeconds: 300 },
  { id: "claude-opus-4-1", provider: "anthropic", displayName: "Claude Opus 4.1", contextWindow: 200_000, inputPer1MMicroUsd: 15_000_000n, outputPer1MMicroUsd: 75_000_000n, cacheReadPer1MMicroUsd: 1_500_000n, cacheWritePer1MMicroUsd: 18_750_000n, cacheTtlSeconds: 300 },
  { id: "claude-sonnet-4-5", provider: "anthropic", displayName: "Claude Sonnet 4.5", contextWindow: 200_000, inputPer1MMicroUsd: 3_000_000n, outputPer1MMicroUsd: 15_000_000n, cacheReadPer1MMicroUsd: 300_000n, cacheWritePer1MMicroUsd: 3_750_000n, cacheTtlSeconds: 300 },
  { id: "claude-sonnet-4", provider: "anthropic", displayName: "Claude Sonnet 4", contextWindow: 200_000, inputPer1MMicroUsd: 3_000_000n, outputPer1MMicroUsd: 15_000_000n, cacheReadPer1MMicroUsd: 300_000n, cacheWritePer1MMicroUsd: 3_750_000n, cacheTtlSeconds: 300 },
  { id: "claude-3-7-sonnet", provider: "anthropic", displayName: "Claude 3.7 Sonnet", contextWindow: 200_000, inputPer1MMicroUsd: 3_000_000n, outputPer1MMicroUsd: 15_000_000n, cacheReadPer1MMicroUsd: 300_000n, cacheWritePer1MMicroUsd: 3_750_000n, cacheTtlSeconds: 300 },
  { id: "claude-haiku-4-5", provider: "anthropic", displayName: "Claude Haiku 4.5", contextWindow: 200_000, inputPer1MMicroUsd: 1_000_000n, outputPer1MMicroUsd: 5_000_000n, cacheReadPer1MMicroUsd: 100_000n, cacheWritePer1MMicroUsd: 1_250_000n, cacheTtlSeconds: 300 },
  { id: "claude-3-5-haiku", provider: "anthropic", displayName: "Claude 3.5 Haiku", contextWindow: 200_000, inputPer1MMicroUsd: 800_000n, outputPer1MMicroUsd: 4_000_000n, cacheReadPer1MMicroUsd: 80_000n, cacheWritePer1MMicroUsd: 1_000_000n, cacheTtlSeconds: 300 },
  // OpenAI
  { id: "gpt-5", provider: "openai", displayName: "GPT-5", contextWindow: 400_000, inputPer1MMicroUsd: 1_250_000n, outputPer1MMicroUsd: 10_000_000n, cacheReadPer1MMicroUsd: 125_000n, cacheWritePer1MMicroUsd: 1_250_000n, cacheTtlSeconds: 300 },
  { id: "gpt-5-mini", provider: "openai", displayName: "GPT-5 Mini", contextWindow: 400_000, inputPer1MMicroUsd: 250_000n, outputPer1MMicroUsd: 2_000_000n, cacheReadPer1MMicroUsd: 25_000n, cacheWritePer1MMicroUsd: 250_000n, cacheTtlSeconds: 300 },
  { id: "gpt-5-nano", provider: "openai", displayName: "GPT-5 Nano", contextWindow: 400_000, inputPer1MMicroUsd: 50_000n, outputPer1MMicroUsd: 400_000n, cacheReadPer1MMicroUsd: 5_000n, cacheWritePer1MMicroUsd: 50_000n, cacheTtlSeconds: 300 },
  { id: "gpt-4.1", provider: "openai", displayName: "GPT-4.1", contextWindow: 1_047_576, inputPer1MMicroUsd: 2_000_000n, outputPer1MMicroUsd: 8_000_000n, cacheReadPer1MMicroUsd: 500_000n, cacheWritePer1MMicroUsd: 2_000_000n, cacheTtlSeconds: 300 },
  { id: "gpt-4.1-mini", provider: "openai", displayName: "GPT-4.1 Mini", contextWindow: 1_047_576, inputPer1MMicroUsd: 400_000n, outputPer1MMicroUsd: 1_600_000n, cacheReadPer1MMicroUsd: 100_000n, cacheWritePer1MMicroUsd: 400_000n, cacheTtlSeconds: 300 },
  { id: "gpt-4.1-nano", provider: "openai", displayName: "GPT-4.1 Nano", contextWindow: 1_047_576, inputPer1MMicroUsd: 100_000n, outputPer1MMicroUsd: 400_000n, cacheReadPer1MMicroUsd: 25_000n, cacheWritePer1MMicroUsd: 100_000n, cacheTtlSeconds: 300 },
  { id: "gpt-4o", provider: "openai", displayName: "GPT-4o", contextWindow: 128_000, inputPer1MMicroUsd: 2_500_000n, outputPer1MMicroUsd: 10_000_000n, cacheReadPer1MMicroUsd: 1_250_000n, cacheWritePer1MMicroUsd: 2_500_000n, cacheTtlSeconds: 300 },
  { id: "gpt-4o-mini", provider: "openai", displayName: "GPT-4o Mini", contextWindow: 128_000, inputPer1MMicroUsd: 150_000n, outputPer1MMicroUsd: 600_000n, cacheReadPer1MMicroUsd: 75_000n, cacheWritePer1MMicroUsd: 150_000n, cacheTtlSeconds: 300 },
  { id: "o3", provider: "openai", displayName: "OpenAI o3", contextWindow: 200_000, inputPer1MMicroUsd: 2_000_000n, outputPer1MMicroUsd: 8_000_000n, cacheReadPer1MMicroUsd: 500_000n, cacheWritePer1MMicroUsd: 2_000_000n, cacheTtlSeconds: 300 },
  { id: "o3-mini", provider: "openai", displayName: "OpenAI o3-mini", contextWindow: 200_000, inputPer1MMicroUsd: 1_100_000n, outputPer1MMicroUsd: 4_400_000n, cacheReadPer1MMicroUsd: 550_000n, cacheWritePer1MMicroUsd: 1_100_000n, cacheTtlSeconds: 300 },
  { id: "o4-mini", provider: "openai", displayName: "OpenAI o4-mini", contextWindow: 200_000, inputPer1MMicroUsd: 1_100_000n, outputPer1MMicroUsd: 4_400_000n, cacheReadPer1MMicroUsd: 275_000n, cacheWritePer1MMicroUsd: 1_100_000n, cacheTtlSeconds: 300 },
  // Google Gemini
  { id: "gemini-2.5-pro", provider: "google", displayName: "Gemini 2.5 Pro", contextWindow: 1_048_576, inputPer1MMicroUsd: 1_250_000n, outputPer1MMicroUsd: 10_000_000n, cacheReadPer1MMicroUsd: 312_500n, cacheWritePer1MMicroUsd: 1_250_000n, cacheTtlSeconds: 300 },
  { id: "gemini-2.5-flash", provider: "google", displayName: "Gemini 2.5 Flash", contextWindow: 1_048_576, inputPer1MMicroUsd: 300_000n, outputPer1MMicroUsd: 2_500_000n, cacheReadPer1MMicroUsd: 75_000n, cacheWritePer1MMicroUsd: 300_000n, cacheTtlSeconds: 300 },
  { id: "gemini-2.5-flash-lite", provider: "google", displayName: "Gemini 2.5 Flash-Lite", contextWindow: 1_048_576, inputPer1MMicroUsd: 100_000n, outputPer1MMicroUsd: 400_000n, cacheReadPer1MMicroUsd: 25_000n, cacheWritePer1MMicroUsd: 100_000n, cacheTtlSeconds: 300 },
  { id: "gemini-2.0-flash", provider: "google", displayName: "Gemini 2.0 Flash", contextWindow: 1_048_576, inputPer1MMicroUsd: 100_000n, outputPer1MMicroUsd: 400_000n, cacheReadPer1MMicroUsd: 25_000n, cacheWritePer1MMicroUsd: 100_000n, cacheTtlSeconds: 300 },
  // DeepSeek
  { id: "deepseek-chat", provider: "deepseek", displayName: "DeepSeek-V3.2 Chat", contextWindow: 128_000, inputPer1MMicroUsd: 270_000n, outputPer1MMicroUsd: 1_100_000n, cacheReadPer1MMicroUsd: 70_000n, cacheWritePer1MMicroUsd: 270_000n, cacheTtlSeconds: 300 },
  { id: "deepseek-reasoner", provider: "deepseek", displayName: "DeepSeek-R1 Reasoner", contextWindow: 128_000, inputPer1MMicroUsd: 550_000n, outputPer1MMicroUsd: 2_190_000n, cacheReadPer1MMicroUsd: 140_000n, cacheWritePer1MMicroUsd: 550_000n, cacheTtlSeconds: 300 },
  // xAI Grok
  { id: "grok-3", provider: "xai", displayName: "Grok 3", contextWindow: 131_072, inputPer1MMicroUsd: 3_000_000n, outputPer1MMicroUsd: 15_000_000n, cacheReadPer1MMicroUsd: 750_000n, cacheWritePer1MMicroUsd: 3_000_000n, cacheTtlSeconds: 300 },
  { id: "grok-3-mini", provider: "xai", displayName: "Grok 3 Mini", contextWindow: 131_072, inputPer1MMicroUsd: 300_000n, outputPer1MMicroUsd: 500_000n, cacheReadPer1MMicroUsd: 75_000n, cacheWritePer1MMicroUsd: 300_000n, cacheTtlSeconds: 300 },
  // Mistral / Qwen / Llama
  { id: "mistral-large-latest", provider: "mistral", displayName: "Mistral Large", contextWindow: 128_000, inputPer1MMicroUsd: 2_000_000n, outputPer1MMicroUsd: 6_000_000n, cacheReadPer1MMicroUsd: 2_000_000n, cacheWritePer1MMicroUsd: 2_000_000n, cacheTtlSeconds: 0 },
  { id: "codestral-latest", provider: "mistral", displayName: "Codestral", contextWindow: 256_000, inputPer1MMicroUsd: 300_000n, outputPer1MMicroUsd: 900_000n, cacheReadPer1MMicroUsd: 300_000n, cacheWritePer1MMicroUsd: 300_000n, cacheTtlSeconds: 0 },
  { id: "qwen3-coder-480b", provider: "qwen", displayName: "Qwen3 Coder 480B", contextWindow: 262_144, inputPer1MMicroUsd: 400_000n, outputPer1MMicroUsd: 1_600_000n, cacheReadPer1MMicroUsd: 100_000n, cacheWritePer1MMicroUsd: 400_000n, cacheTtlSeconds: 300 },
  { id: "llama-3.3-70b-versatile", provider: "groq", displayName: "Llama 3.3 70B (Groq)", contextWindow: 128_000, inputPer1MMicroUsd: 590_000n, outputPer1MMicroUsd: 790_000n, cacheReadPer1MMicroUsd: 590_000n, cacheWritePer1MMicroUsd: 590_000n, cacheTtlSeconds: 0 },
  // Local Zero-API-Cost Inference (BYO Hardware)
  { id: "ollama/qwen3-coder", provider: "ollama", displayName: "Ollama Qwen3 Coder (Local)", contextWindow: 128_000, inputPer1MMicroUsd: 0n, outputPer1MMicroUsd: 0n, cacheReadPer1MMicroUsd: 0n, cacheWritePer1MMicroUsd: 0n, cacheTtlSeconds: 0 },
  { id: "ollama/llama3.3", provider: "ollama", displayName: "Ollama Llama 3.3 (Local)", contextWindow: 128_000, inputPer1MMicroUsd: 0n, outputPer1MMicroUsd: 0n, cacheReadPer1MMicroUsd: 0n, cacheWritePer1MMicroUsd: 0n, cacheTtlSeconds: 0 },
];

const CATALOG_MAP = new Map<string, ModelPricing>(
  MODEL_PRICING_CATALOG.map((m) => [m.id.toLowerCase(), m]),
);

/**
 * Resolves exact or date-suffixed model IDs (e.g. `claude-sonnet-4-5-20250929`,
 * `anthropic/claude-opus-4-5`, `ollama/deepseek-r1:14b`).
 */
export function resolveModelPricing(rawModelId: string): ModelPricing {
  const normalized = rawModelId.trim().toLowerCase();
  if (!normalized) {
    throw new Error("Model ID must not be empty");
  }
  if (normalized.startsWith("ollama/") || normalized.startsWith("local/") || normalized.startsWith("vllm/")) {
    const exactLocal = CATALOG_MAP.get(normalized);
    if (exactLocal) return exactLocal;
    return {
      id: normalized,
      provider: normalized.split("/")[0] ?? "local",
      displayName: `${rawModelId} (Local $0)`,
      contextWindow: 128_000,
      inputPer1MMicroUsd: 0n,
      outputPer1MMicroUsd: 0n,
      cacheReadPer1MMicroUsd: 0n,
      cacheWritePer1MMicroUsd: 0n,
      cacheTtlSeconds: 0,
    };
  }

  const withoutPrefix = normalized.includes("/") ? normalized.slice(normalized.indexOf("/") + 1) : normalized;
  const exact = CATALOG_MAP.get(withoutPrefix) ?? CATALOG_MAP.get(normalized);
  if (exact) return exact;

  // Match versioned/dated model names by longest prefix match
  let best: ModelPricing | null = null;
  for (const m of MODEL_PRICING_CATALOG) {
    if (withoutPrefix.startsWith(m.id)) {
      if (!best || m.id.length > best.id.length) {
        best = m;
      }
    }
  }
  if (best) return best;

  // Conservative safe fallback (Claude Sonnet 4.5 list price) so unknown models never under-count spend
  return {
    id: withoutPrefix,
    provider: "unknown",
    displayName: `${rawModelId} (Fallback Rate)`,
    contextWindow: 200_000,
    inputPer1MMicroUsd: 3_000_000n,
    outputPer1MMicroUsd: 15_000_000n,
    cacheReadPer1MMicroUsd: 300_000n,
    cacheWritePer1MMicroUsd: 3_750_000n,
    cacheTtlSeconds: 300,
  };
}

function assertNonNegativeSafeInt(value: number, label: string): bigint {
  if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
    throw new Error(`${label} must be a non-negative integer, got ${String(value)}`);
  }
  return BigInt(value);
}

function computeScaledMicroUsd(tokens: bigint, ratePer1MMicroUsd: bigint): bigint {
  if (tokens === 0n || ratePer1MMicroUsd === 0n) return 0n;
  return (tokens * ratePer1MMicroUsd + HALF_MILLION) / ONE_MILLION;
}

export function calculateTokenCost(modelId: string, usage: TokenUsage): CostBreakdown {
  const pricing = resolveModelPricing(modelId);
  const input = assertNonNegativeSafeInt(usage.inputTokens, "inputTokens");
  const output = assertNonNegativeSafeInt(usage.outputTokens, "outputTokens");
  const cacheRead = assertNonNegativeSafeInt(usage.cacheReadTokens ?? 0, "cacheReadTokens");
  const cacheWrite = assertNonNegativeSafeInt(usage.cacheWriteTokens ?? 0, "cacheWriteTokens");

  const inputMicroUsd = computeScaledMicroUsd(input, pricing.inputPer1MMicroUsd);
  const outputMicroUsd = computeScaledMicroUsd(output, pricing.outputPer1MMicroUsd);
  const cacheReadMicroUsd = computeScaledMicroUsd(cacheRead, pricing.cacheReadPer1MMicroUsd);
  const cacheWriteMicroUsd = computeScaledMicroUsd(cacheWrite, pricing.cacheWritePer1MMicroUsd);

  return {
    modelId: pricing.id,
    inputMicroUsd,
    outputMicroUsd,
    cacheReadMicroUsd,
    cacheWriteMicroUsd,
    totalMicroUsd: inputMicroUsd + outputMicroUsd + cacheReadMicroUsd + cacheWriteMicroUsd,
  };
}

/**
 * Parses a decimal USD string (e.g. "5", "12.50", "0.004250") into exact BigInt micro-USD.
 * Never uses Number/parseFloat to avoid binary representation drift.
 */
export function parseUsdToMicroUsd(amountStr: string): bigint {
  const cleaned = amountStr.trim().replace(/^\$/, "");
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid USD amount "${amountStr}" (expected non-negative decimal with <= 6 fractional digits)`);
  }
  const whole = BigInt(match[1]!);
  const frac = BigInt((match[2] ?? "").padEnd(6, "0"));
  return whole * MICRO_PER_USD + frac;
}

/**
 * Formats micro-USD into exact currency display string (2 or 4 decimals, half-up integer rounding).
 */
export function formatMoney(
  microUsd: bigint,
  currency: CurrencyCode = "USD",
  eurRateBps = 9200,
  decimals: 2 | 4 = 2,
): string {
  const negative = microUsd < 0n;
  let absMicro = negative ? -microUsd : microUsd;
  if (currency === "EUR") {
    absMicro = (absMicro * BigInt(eurRateBps) + 5000n) / 10000n;
  }
  const divisor = decimals === 4 ? 100n : 10_000n;
  const half = divisor / 2n;
  const scaled = (absMicro + half) / divisor;
  const factor = decimals === 4 ? 10_000n : 100n;
  const whole = scaled / factor;
  const frac = (scaled % factor).toString().padStart(decimals, "0");
  const wholeWithCommas = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const symbol = currency === "EUR" ? "€" : "$";
  return `${negative ? "-" : ""}${symbol}${wholeWithCommas}.${frac}`;
}
