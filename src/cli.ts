#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateCircuit, parseTranscriptJsonl } from "./core/circuit-breaker.ts";
import { auditMcpConfig } from "./core/mcp-xray.ts";
import { formatMoney } from "./core/microcent-ledger.ts";
import { getPresetProfile } from "./core/profiles.ts";
import type { BurnClampPolicy } from "./core/types.ts";
import { WalAuditStore } from "./core/wal-audit-store.ts";

function jsonBigIntReplacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? value.toString() : value;
}

function parseFlags(args: string[]): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!;
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = args[i + 1];
      if (!next || next.startsWith("--")) {
        flags.set(key, "true");
      } else {
        flags.set(key, next);
        i += 1;
      }
    } else {
      positional.push(token);
    }
  }
  return { positional, flags };
}

function loadPolicy(flags: Map<string, string>): BurnClampPolicy {
  const policyPath = flags.get("policy");
  if (policyPath) {
    const raw = readFileSync(resolve(policyPath), "utf8");
    const parsed = JSON.parse(raw) as BurnClampPolicy;
    if (!parsed || parsed.schemaVersion !== "1.0.0") {
      throw new Error(`Invalid policy file "${policyPath}": expected schemaVersion "1.0.0"`);
    }
    return parsed;
  }
  const profile = flags.get("profile") ?? "solo";
  return getPresetProfile(profile);
}

function writeOut(outPath: string, content: string): void {
  const abs = resolve(outPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, "utf8");
}

function renderXrayMarkdown(report: ReturnType<typeof auditMcpConfig>, currency: "USD" | "EUR", rateBps: number): string {
  const lines: string[] = [
    `# BurnClamp MCP Context-Bloat X-Ray Report`,
    ``,
    `- **Format:** \`${report.formatDetected}\` · **Model:** \`${report.modelId}\` (${report.contextWindowTokens.toLocaleString("en-US")} ctx)`,
    `- **Total Upfront Tool Tax:** **${report.totalUpfrontTokens.toLocaleString("en-US")} tokens** (${report.contextSharePercent}% of context window across ${report.totalServers} servers / ${report.totalTools} tools)`,
    `- **Bloat Score:** **${report.bloatScore} / 100**`,
    `- **Estimated Monthly Overhead:** **${formatMoney(report.monthlyOverheadMicroUsd, currency, rateBps)}** (${report.assumptions.sessionsPerMonth} sessions × ${report.assumptions.turnsPerSession} turns, ${report.assumptions.uncachedTurnRatioPercent}% uncached)`,
    `- **Projected Monthly Savings After Pruning:** **${formatMoney(report.projectedSavingsMicroUsd, currency, rateBps)}** (-${report.projectedSavingsPercent}% upfront tokens)`,
    ``,
    `| Server | Source | Tools | Tokens | % Window | Monthly Cost | Status | Recommendation |`,
    `| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |`,
  ];
  for (const s of report.servers) {
    lines.push(
      `| \`${s.serverName}\` | ${s.source} | ${s.toolCount} | ${s.estimatedTokens.toLocaleString("en-US")} | ${s.contextSharePercent}% | ${formatMoney(s.monthlyWasteMicroUsd, currency, rateBps)} | **${s.status}** | ${s.recommendation} |`,
    );
  }
  return lines.join("\n") + "\n";
}

function renderGuardMarkdown(res: ReturnType<typeof evaluateCircuit>, policy: BurnClampPolicy): string {
  const lines: string[] = [
    `# BurnClamp Circuit-Breaker Verdict: ${res.verdict} (Exit ${res.exitCode})`,
    ``,
    `- **Profile:** \`${policy.profile}\` · **State:** \`${res.state}\` · **Events Audited:** ${res.eventCount}`,
    `- **Session Spend:** **${formatMoney(res.sessionMicroUsd, policy.currency, policy.eurRateBps, 4)}** (Cap: $${policy.budgets.maxSessionUsd})`,
    `- **Cache-TTL Cliff Waste:** ${formatMoney(res.cacheMissWasteMicroUsd, policy.currency, policy.eurRateBps, 4)}`,
    `- **Tokens:** input=${res.totalInputTokens.toLocaleString("en-US")}, output=${res.totalOutputTokens.toLocaleString("en-US")}, cache_read=${res.totalCacheReadTokens.toLocaleString("en-US")}, cache_write=${res.totalCacheWriteTokens.toLocaleString("en-US")}`,
    `- **DLP Redactions:** ${res.dlpFindingsCount}`,
    ``,
    `## Findings (${res.findings.length})`,
  ];
  if (res.findings.length === 0) {
    lines.push(`- None — session within all spend, cache, loop, and DLP guardrails.`);
  } else {
    for (const f of res.findings) {
      lines.push(`- **[${f.severity}] \`${f.code}\`**: ${f.message}`);
    }
  }
  return lines.join("\n") + "\n";
}

function printUsage(): void {
  process.stdout.write(
    [
      "BurnClamp v1.0.0 — Local-First BYOK AI Agent & MCP FinOps Circuit-Breaker",
      "",
      "Usage:",
      "  burnclamp init --profile <solo|agency|compliance|ci-fleet> [--project <tag>] [--client <tag>] [--out <file>]",
      "  burnclamp xray <mcp-config.json> [--model <id>] [--policy <file>] [--emit-pruned <file>] [--format json|md]",
      "  burnclamp guard <transcript.jsonl> [--profile <name> | --policy <file>] [--db <ledger.sqlite>] [--format json|md]",
      "  burnclamp report --db <ledger.sqlite> [--format csv|json|md] [--out <file>]",
      "  burnclamp audit-verify --db <ledger.sqlite>",
      "",
      "Deterministic Exit Codes: 0 = PASS/WARN | 2 = CIRCUIT TRIPPED / TAMPER DETECTED | 1 = ERROR",
      "",
    ].join("\n"),
  );
}

export function runCli(argv: string[]): number {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    printUsage();
    return 0;
  }

  const { positional, flags } = parseFlags(rest);

  try {
    if (command === "init") {
      const profileName = flags.get("profile") ?? "solo";
      const base = getPresetProfile(profileName);
      const customized: BurnClampPolicy = {
        ...base,
        projectTag: flags.get("project") ?? base.projectTag,
        clientTag: flags.get("client") ?? base.clientTag,
      };
      const payload = JSON.stringify(customized, null, 2) + "\n";
      const outPath = flags.get("out");
      if (outPath) {
        writeOut(outPath, payload);
        process.stdout.write(`Wrote ${profileName} policy to ${resolve(outPath)}\n`);
      } else {
        process.stdout.write(payload);
      }
      return 0;
    }

    if (command === "xray") {
      const inputPath = positional[0];
      if (!inputPath) {
        throw new Error("Missing <mcp-config.json> path for xray");
      }
      const rawJson = JSON.parse(readFileSync(resolve(inputPath), "utf8")) as unknown;
      const policy = loadPolicy(flags);
      const report = auditMcpConfig(rawJson, {
        modelId: flags.get("model") ?? "claude-sonnet-4-5",
        turnsPerSession: flags.has("turns") ? Number(flags.get("turns")) : undefined,
        sessionsPerMonth: flags.has("sessions") ? Number(flags.get("sessions")) : undefined,
        policy,
      });

      const emitPruned = flags.get("emit-pruned");
      if (emitPruned) {
        writeOut(emitPruned, JSON.stringify(report.prunedConfig, null, 2) + "\n");
      }

      const format = (flags.get("format") ?? "json").toLowerCase();
      const output =
        format === "md"
          ? renderXrayMarkdown(report, policy.currency, policy.eurRateBps)
          : JSON.stringify(report, jsonBigIntReplacer, 2) + "\n";

      const outPath = flags.get("out");
      if (outPath) {
        writeOut(outPath, output);
      } else {
        process.stdout.write(output);
      }
      return report.prunedServers.length > 0 && flags.get("fail-on-bloat") === "true" ? 2 : 0;
    }

    if (command === "guard") {
      const transcriptPath = positional[0];
      if (!transcriptPath) {
        throw new Error("Missing <transcript.jsonl> path for guard");
      }
      const policy = loadPolicy(flags);
      const events = parseTranscriptJsonl(readFileSync(resolve(transcriptPath), "utf8"));
      const dbPath = flags.get("db");
      let priorTotal = 0n;
      let store: WalAuditStore | null = null;
      if (dbPath) {
        store = new WalAuditStore(resolve(dbPath));
        priorTotal = store.getTotalMicroUsd();
      }

      try {
        const result = evaluateCircuit(events, policy, {
          dailyPriorMicroUsd: priorTotal,
          monthlyPriorMicroUsd: priorTotal,
        });

        if (store) {
          const lastEv = result.sanitizedEvents[result.sanitizedEvents.length - 1];
          store.append({
            timestamp: lastEv?.timestamp ?? new Date().toISOString(),
            eventType: "CIRCUIT_EVALUATION",
            sessionId: lastEv?.sessionId ?? "unknown-session",
            projectTag: lastEv?.projectTag ?? policy.projectTag,
            clientTag: lastEv?.clientTag ?? policy.clientTag ?? "internal",
            model: lastEv?.model ?? "mixed",
            totalMicroUsd: result.sessionMicroUsd,
            verdict: result.verdict,
            payload: {
              profile: policy.profile,
              eventCount: result.eventCount,
              findings: result.findings.map((f) => ({ code: f.code, severity: f.severity })),
              dlpFindingsCount: result.dlpFindingsCount,
            },
          });
        }

        const format = (flags.get("format") ?? "json").toLowerCase();
        const output =
          format === "md"
            ? renderGuardMarkdown(result, policy)
            : JSON.stringify(result, jsonBigIntReplacer, 2) + "\n";

        const outPath = flags.get("out");
        if (outPath) {
          writeOut(outPath, output);
        } else {
          process.stdout.write(output);
        }
        return result.exitCode;
      } finally {
        store?.close();
      }
    }

    if (command === "report") {
      const dbPath = flags.get("db");
      if (!dbPath) {
        throw new Error("Missing --db <ledger.sqlite> for report");
      }
      const store = new WalAuditStore(resolve(dbPath));
      try {
        const format = (flags.get("format") ?? "csv").toLowerCase();
        let output: string;
        if (format === "csv") {
          output = store.exportCsv();
        } else if (format === "json") {
          output = JSON.stringify(
            {
              entries: store.listEntries(),
              totalMicroUsd: store.getTotalMicroUsd().toString(),
              chain: store.verifyAuditChain(),
            },
            null,
            2,
          ) + "\n";
        } else {
          const entries = store.listEntries();
          const total = store.getTotalMicroUsd();
          const chain = store.verifyAuditChain();
          output = [
            `# BurnClamp Audit Ledger Report`,
            ``,
            `- **Entries:** ${entries.length} · **Total Spend:** ${formatMoney(total, "USD", 9200, 4)}`,
            `- **SHA-256 Chain Integrity:** ${chain.valid ? "VERIFIED" : `BROKEN (${chain.reason})`}`,
            ``,
            `| Seq | Timestamp | Session | Project | Client | Model | Spend (USD) | Verdict |`,
            `| :-: | :--- | :--- | :--- | :--- | :--- | :---: | :---: |`,
            ...entries.map(
              (e) =>
                `| ${e.seq} | ${e.timestamp} | \`${e.sessionId}\` | \`${e.projectTag}\` | \`${e.clientTag}\` | \`${e.model}\` | ${formatMoney(BigInt(e.totalMicroUsd), "USD", 9200, 4)} | **${e.verdict}** |`,
            ),
            "",
          ].join("\n");
        }
        const outPath = flags.get("out");
        if (outPath) {
          writeOut(outPath, output);
        } else {
          process.stdout.write(output);
        }
        return 0;
      } finally {
        store.close();
      }
    }

    if (command === "audit-verify") {
      const dbPath = flags.get("db");
      if (!dbPath) {
        throw new Error("Missing --db <ledger.sqlite> for audit-verify");
      }
      const store = new WalAuditStore(resolve(dbPath));
      try {
        const verification = store.verifyAuditChain();
        process.stdout.write(JSON.stringify(verification, null, 2) + "\n");
        return verification.valid ? 0 : 2;
      } finally {
        store.close();
      }
    }

    throw new Error(`Unknown command "${command}". Run "burnclamp --help" for usage.`);
  } catch (err) {
    process.stderr.write(`BurnClamp error: ${(err as Error).message}\n`);
    return 1;
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exitCode = runCli(process.argv.slice(2));
}
