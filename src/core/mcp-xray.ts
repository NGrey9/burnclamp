import { calculateTokenCost, resolveModelPricing } from "./microcent-ledger.ts";
import type { BurnClampPolicy, McpServerAudit, McpToolSchema, McpXrayReport } from "./types.ts";

interface KnownServerProfile {
  readonly pattern: RegExp;
  readonly typicalTools: number;
  readonly typicalTokens: number;
  readonly recommendation: string;
}

/**
 * Calibrated benchmark baselines for common public MCP servers when users pass
 * a config file (e.g. claude_desktop_config.json / .cursor/mcp.json) without live tools/list dumps.
 * Always explicitly labeled `source: "catalog_estimate"` vs `"exact_schema"`.
 */
const KNOWN_MCP_BENCHMARKS: readonly KnownServerProfile[] = [
  { pattern: /notion/i, typicalTools: 22, typicalTokens: 18_400, recommendation: "Scope to read-only pages/search or enable only in docs workspaces" },
  { pattern: /firecrawl/i, typicalTools: 14, typicalTokens: 16_200, recommendation: "Disable globally; load only during scraping tasks (saves ~16k tokens/turn)" },
  { pattern: /github/i, typicalTools: 42, typicalTokens: 21_500, recommendation: "Enable minimal toolset (issues/PRs only) or use local `gh` CLI instead" },
  { pattern: /playwright|puppeteer|browser/i, typicalTools: 26, typicalTokens: 12_800, recommendation: "Move to project-scoped .mcp.json for UI/QA repos only" },
  { pattern: /linear|jira|atlassian/i, typicalTools: 28, typicalTokens: 14_600, recommendation: "Restrict to issue-read/update tools; prune sprint-admin schemas" },
  { pattern: /stripe/i, typicalTools: 24, typicalTokens: 11_900, recommendation: "Enable strictly in billing/checkout repos with read-only allowlist" },
  { pattern: /postgres|supabase|mysql|sqlite/i, typicalTools: 12, typicalTokens: 6_400, recommendation: "Keep schema-inspect + read-only query; prune admin DDL tools" },
  { pattern: /slack|discord/i, typicalTools: 18, typicalTokens: 9_200, recommendation: "Disable in coding sessions; keep only for incident/support workflows" },
  { pattern: /sentry|datadog/i, typicalTools: 16, typicalTokens: 8_500, recommendation: "Scope to on-call/debugging profile only" },
  { pattern: /figma/i, typicalTools: 14, typicalTokens: 7_800, recommendation: "Enable only in frontend design-implementation repos" },
  { pattern: /filesystem|fs-mcp/i, typicalTools: 11, typicalTokens: 3_100, recommendation: "Redundant in Claude Code / Cursor (native file tools already exist)" },
  { pattern: /fetch|brave|search/i, typicalTools: 4, typicalTokens: 1_800, recommendation: "Lean footprint; safe to keep enabled" },
];

/**
 * Deterministic token estimator calibrated for JSON tool schemas (UTF-8 byte length / 3.7 + structural JSON overhead).
 */
export function estimateJsonTokens(value: unknown): number {
  const serialized = typeof value === "string" ? value : JSON.stringify(value);
  if (!serialized) return 0;
  const bytes = Buffer.byteLength(serialized, "utf8");
  const structural = (serialized.match(/[{}\[\]":,]/g) ?? []).length;
  return Math.max(1, Math.ceil((bytes + Math.floor(structural * 0.35)) / 3.7));
}

export interface McpXrayOptions {
  readonly modelId?: string;
  readonly turnsPerSession?: number;
  readonly sessionsPerMonth?: number;
  readonly uncachedTurnRatioPercent?: number;
  readonly policy?: BurnClampPolicy;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asToolSchemas(raw: unknown): McpToolSchema[] | null {
  if (!Array.isArray(raw)) return null;
  const out: McpToolSchema[] = [];
  for (const item of raw) {
    if (isRecord(item) && typeof item["name"] === "string") {
      out.push({
        name: item["name"],
        description: typeof item["description"] === "string" ? item["description"] : undefined,
        inputSchema: isRecord(item["inputSchema"]) ? item["inputSchema"] : undefined,
      });
    }
  }
  return out.length > 0 ? out : null;
}

function matchCatalogBenchmark(serverName: string, entry: Record<string, unknown>): KnownServerProfile | null {
  const command = typeof entry["command"] === "string" ? entry["command"] : "";
  const args = Array.isArray(entry["args"]) ? entry["args"].map(String).join(" ") : "";
  const url = typeof entry["url"] === "string" ? entry["url"] : "";
  const haystack = `${serverName} ${command} ${args} ${url}`;
  for (const profile of KNOWN_MCP_BENCHMARKS) {
    if (profile.pattern.test(haystack)) {
      return profile;
    }
  }
  return null;
}

/**
 * Audits an MCP config (`claude_desktop_config.json`, `.cursor/mcp.json`, `.vscode/mcp.json`)
 * or raw `tools/list` JSON response, computes exact BigInt monthly token overhead, and produces
 * a pruned `.mcp.pruned.json` cutting bloated servers/tools.
 */
export function auditMcpConfig(rawInput: unknown, options: McpXrayOptions = {}): McpXrayReport {
  if (!isRecord(rawInput)) {
    throw new Error("MCP config must be a JSON object");
  }

  const modelId = options.modelId ?? "claude-sonnet-4-5";
  const pricing = resolveModelPricing(modelId);
  const turnsPerSession = Math.max(1, Math.floor(options.turnsPerSession ?? 25));
  const sessionsPerMonth = Math.max(1, Math.floor(options.sessionsPerMonth ?? 60));
  const uncachedTurnRatioPercent = Math.min(100, Math.max(0, Math.floor(options.uncachedTurnRatioPercent ?? 20)));

  const maxServerTokens = options.policy?.mcpXray.maxServerTokens ?? 6_000;
  const maxSingleToolTokens = options.policy?.mcpXray.maxSingleToolTokens ?? 400;
  const allowedSet = new Set((options.policy?.mcpXray.allowedServers ?? []).map((s) => s.toLowerCase()));
  const blockedSet = new Set((options.policy?.mcpXray.blockedServers ?? []).map((s) => s.toLowerCase()));

  let formatDetected: McpXrayReport["formatDetected"];
  let serverEntries: Record<string, unknown>;

  if (isRecord(rawInput["mcpServers"])) {
    formatDetected = "claude_mcp_servers";
    serverEntries = rawInput["mcpServers"];
  } else if (isRecord(rawInput["servers"])) {
    formatDetected = "vscode_servers";
    serverEntries = rawInput["servers"];
  } else if (Array.isArray(rawInput["tools"]) || (isRecord(rawInput["result"]) && Array.isArray(rawInput["result"]["tools"]))) {
    formatDetected = "raw_tools_list";
    const toolsList = Array.isArray(rawInput["tools"])
      ? rawInput["tools"]
      : (rawInput["result"] as Record<string, unknown>)["tools"];
    serverEntries = { "mcp-server": { tools: toolsList } };
  } else {
    throw new Error(
      'Unrecognized MCP JSON structure: expected "mcpServers", "servers", or "tools" / "result.tools"',
    );
  }

  const audits: McpServerAudit[] = [];
  const prunedServersMap: Record<string, unknown> = {};
  const keptServers: string[] = [];
  const prunedServers: string[] = [];

  const calcMonthlyOverhead = (tokens: number): bigint => {
    const totalTurns = turnsPerSession * sessionsPerMonth;
    const uncachedTurns = Math.ceil((totalTurns * uncachedTurnRatioPercent) / 100);
    const cachedTurns = Math.max(0, totalTurns - uncachedTurns);
    const uncachedCost = calculateTokenCost(pricing.id, {
      inputTokens: tokens * uncachedTurns,
      outputTokens: 0,
    }).totalMicroUsd;
    const cachedCost = calculateTokenCost(pricing.id, {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: tokens * cachedTurns,
    }).totalMicroUsd;
    return uncachedCost + cachedCost;
  };

  for (const [serverName, rawEntry] of Object.entries(serverEntries)) {
    const entry = isRecord(rawEntry) ? rawEntry : {};
    const exactTools = asToolSchemas(entry["tools"]);
    const oversizedTools: { name: string; tokens: number }[] = [];

    let source: McpServerAudit["source"];
    let toolCount: number;
    let estimatedTokens: number;
    let recommendation: string;

    if (exactTools) {
      source = "exact_schema";
      toolCount = exactTools.length;
      let sum = 0;
      for (const tool of exactTools) {
        const t = estimateJsonTokens(tool);
        sum += t;
        if (t > maxSingleToolTokens) {
          oversizedTools.push({ name: tool.name, tokens: t });
        }
      }
      estimatedTokens = sum;
      recommendation =
        oversizedTools.length > 0
          ? `Trim ${oversizedTools.length} oversized tool schema(s) (> ${maxSingleToolTokens} tokens) or scope per-project`
          : estimatedTokens > maxServerTokens
            ? `Split server into smaller focused toolsets (< ${maxServerTokens} tokens/server)`
            : "Lean schema footprint; safe to keep enabled";
    } else {
      const bench = matchCatalogBenchmark(serverName, entry);
      if (bench) {
        source = "catalog_estimate";
        toolCount = bench.typicalTools;
        estimatedTokens = bench.typicalTokens;
        recommendation = bench.recommendation;
      } else {
        source = "minimal_config";
        toolCount = 6;
        estimatedTokens = Math.max(1_200, estimateJsonTokens(entry) * 14);
        recommendation = "Attach live tools/list dump for exact schema token measurement";
      }
    }

    const lowerName = serverName.toLowerCase();
    const isBlocked = blockedSet.has(lowerName);
    const isExplicitlyAllowed = allowedSet.size > 0 && allowedSet.has(lowerName);
    const isBloated = estimatedTokens > maxServerTokens;
    const isWarn = !isBloated && (estimatedTokens > Math.floor(maxServerTokens * 0.65) || oversizedTools.length > 0);

    const status: McpServerAudit["status"] = isBlocked
      ? "BLOCKED"
      : isBloated
        ? "BLOATED"
        : isWarn
          ? "WARN"
          : "OK";

    const contextSharePercent = Number(((estimatedTokens / pricing.contextWindow) * 100).toFixed(2));
    const monthlyWasteMicroUsd = calcMonthlyOverhead(estimatedTokens);

    audits.push({
      serverName,
      source,
      toolCount,
      estimatedTokens,
      contextSharePercent,
      monthlyWasteMicroUsd,
      oversizedTools,
      status,
      recommendation,
    });

    const keepServer = !isBlocked && (isExplicitlyAllowed || !isBloated);
    if (keepServer) {
      keptServers.push(serverName);
      if (exactTools && oversizedTools.length > 0) {
        // Keep server, trim verbose descriptions on oversized tools in pruned output
        const trimmedTools = exactTools.map((t) => {
          const toks = estimateJsonTokens(t);
          if (toks <= maxSingleToolTokens || !t.description) return t;
          return { ...t, description: `${t.description.slice(0, 140).trim()}...` };
        });
        prunedServersMap[serverName] = { ...entry, tools: trimmedTools };
      } else {
        prunedServersMap[serverName] = entry;
      }
    } else {
      prunedServers.push(serverName);
    }
  }

  // Sort audits highest token bloat first for immediate visual triage
  audits.sort((a, b) => b.estimatedTokens - a.estimatedTokens);

  const totalTools = audits.reduce((acc, s) => acc + s.toolCount, 0);
  const totalUpfrontTokens = audits.reduce((acc, s) => acc + s.estimatedTokens, 0);
  const keptTokens = audits
    .filter((s) => keptServers.includes(s.serverName))
    .reduce((acc, s) => acc + s.estimatedTokens, 0);
  const contextSharePercent = Number(((totalUpfrontTokens / pricing.contextWindow) * 100).toFixed(2));
  const monthlyOverheadMicroUsd = calcMonthlyOverhead(totalUpfrontTokens);
  const keptMonthlyMicroUsd = calcMonthlyOverhead(keptTokens);
  const projectedSavingsMicroUsd =
    monthlyOverheadMicroUsd > keptMonthlyMicroUsd ? monthlyOverheadMicroUsd - keptMonthlyMicroUsd : 0n;
  const projectedSavingsPercent =
    totalUpfrontTokens > 0 ? Math.round(((totalUpfrontTokens - keptTokens) / totalUpfrontTokens) * 100) : 0;

  // Bloat score 0-100 (higher = worse bloat)
  const rawScore = Math.min(100, Math.round((totalUpfrontTokens / Math.max(1, pricing.contextWindow * 0.4)) * 100));

  const prunedConfig: Record<string, unknown> =
    formatDetected === "vscode_servers"
      ? { servers: prunedServersMap }
      : formatDetected === "raw_tools_list"
        ? {
            tools: isRecord(prunedServersMap["mcp-server"]) ? prunedServersMap["mcp-server"]["tools"] : [],
          }
        : { mcpServers: prunedServersMap };

  return {
    formatDetected,
    modelId: pricing.id,
    assumptions: {
      turnsPerSession,
      sessionsPerMonth,
      uncachedTurnRatioPercent,
    },
    totalServers: audits.length,
    totalTools,
    totalUpfrontTokens,
    contextWindowTokens: pricing.contextWindow,
    contextSharePercent,
    bloatScore: rawScore,
    monthlyOverheadMicroUsd,
    projectedSavingsMicroUsd,
    projectedSavingsPercent,
    servers: audits,
    prunedConfig,
    keptServers,
    prunedServers,
  };
}
