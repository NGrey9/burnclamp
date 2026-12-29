import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  auditMcpConfig,
  calculateTokenCost,
  evaluateCircuit,
  formatMoney,
  getPresetProfile,
  isValidIban,
  isValidLuhnCard,
  MODEL_PRICING_CATALOG,
  parseTranscriptJsonl,
  parseUsdToMicroUsd,
  redactText,
  resolveModelPricing,
  sanitizeCsvCell,
  verifyZeroLeak,
  WalAuditStore,
} from "../src/index.ts";

const __dirname = resolve(fileURLToPath(import.meta.url), "..");
const ROOT = resolve(__dirname, "..");

describe("BurnClamp Core — BigInt Ledger, MCP X-Ray, Circuit Breaker, DLP & SHA-256 SQLite WAL", () => {
  it("1. enforces exact BigInt micro-USD pricing across >= 30 models with zero float drift", () => {
    assert.ok(MODEL_PRICING_CATALOG.length >= 30, `Expected >= 30 models, got ${MODEL_PRICING_CATALOG.length}`);

    // Claude Sonnet 4.5: $3/1M input, $15/1M output, $0.30/1M cache read, $3.75/1M cache write
    const sonnet = calculateTokenCost("claude-sonnet-4-5-20250929", {
      inputTokens: 1_000_000,
      outputTokens: 100_000,
      cacheReadTokens: 2_000_000,
      cacheWriteTokens: 500_000,
    });
    assert.equal(sonnet.inputMicroUsd, 3_000_000n);
    assert.equal(sonnet.outputMicroUsd, 1_500_000n);
    assert.equal(sonnet.cacheReadMicroUsd, 600_000n);
    assert.equal(sonnet.cacheWriteMicroUsd, 1_875_000n);
    assert.equal(sonnet.totalMicroUsd, 6_975_000n);
    assert.equal(formatMoney(sonnet.totalMicroUsd, "USD", 9200, 2), "$6.98");
    assert.equal(formatMoney(sonnet.totalMicroUsd, "USD", 9200, 4), "$6.9750");
    assert.equal(formatMoney(sonnet.totalMicroUsd, "EUR", 9200, 2), "€6.42");

    // Local Ollama resolves to exact $0.00
    const local = calculateTokenCost("ollama/deepseek-r1:14b", { inputTokens: 500_000, outputTokens: 200_000 });
    assert.equal(local.totalMicroUsd, 0n);
    assert.equal(resolveModelPricing("openai/gpt-5-mini").id, "gpt-5-mini");
    assert.equal(parseUsdToMicroUsd("12.345678"), 12_345_678n);
  });

  it("2. audits bloated MCP configs and raw tools/list schemas and emits pruned config", () => {
    const bloatedJson = JSON.parse(readFileSync(join(ROOT, "fixtures/mcp-bloated-6servers.json"), "utf8"));
    const solo = getPresetProfile("solo");
    const report = auditMcpConfig(bloatedJson, { modelId: "claude-sonnet-4-5", policy: solo });

    assert.equal(report.formatDetected, "claude_mcp_servers");
    assert.equal(report.totalServers, 6);
    assert.ok(report.totalUpfrontTokens > 80_000, `Expected >80k tokens, got ${report.totalUpfrontTokens}`);
    assert.ok(report.prunedServers.length >= 4, "Must prune bloated servers");
    assert.ok(report.keptServers.includes("fetch"), "Must keep lean fetch server");
    assert.ok(report.projectedSavingsPercent >= 80, `Expected >=80% reduction, got ${report.projectedSavingsPercent}%`);
    assert.ok(report.projectedSavingsMicroUsd > 0n);

    // Raw tools/list schema exact measurement + oversized description trimming
    const rawTools = {
      tools: [
        { name: "tiny_ping", description: "Ping", inputSchema: { type: "object", properties: {} } },
        {
          name: "mega_query",
          description: "Detailed enterprise schema documentation ".repeat(60),
          inputSchema: { type: "object", properties: { sql: { type: "string" } } },
        },
      ],
    };
    const rawAudit = auditMcpConfig(rawTools, { modelId: "gpt-5", policy: solo });
    assert.equal(rawAudit.formatDetected, "raw_tools_list");
    assert.equal(rawAudit.servers[0]!.source, "exact_schema");
    assert.equal(rawAudit.servers[0]!.oversizedTools.length, 1);
    assert.equal(rawAudit.servers[0]!.oversizedTools[0]!.name, "mega_query");
  });

  it("3. trips circuit breaker on cap breach, 5-min cache-TTL cliff, loop thrash, and DLP leak", () => {
    const runawayEvents = parseTranscriptJsonl(readFileSync(join(ROOT, "fixtures/claude-session-runaway.jsonl"), "utf8"));
    const agencyPolicy = getPresetProfile("agency");
    const evalRunaway = evaluateCircuit(runawayEvents, agencyPolicy);

    assert.equal(evalRunaway.verdict, "TRIPPED");
    assert.equal(evalRunaway.exitCode, 2);
    assert.equal(evalRunaway.state, "OPEN");
    const codes = new Set(evalRunaway.findings.map((f) => f.code));
    assert.ok(codes.has("LOOP_THRASH_DETECTED"), "Must trip on repeated read_file loop");
    assert.ok(codes.has("CACHE_TTL_CLIFF_MISS"), "Must detect 8-min prompt cache TTL miss");
    assert.ok(codes.has("DLP_SECRET_LEAK"), "Must flag IBAN/email leak under agency policy");
    assert.ok(evalRunaway.cacheMissWasteMicroUsd > 0n);
    assert.equal(evalRunaway.sanitizedEvents[0]!.promptExcerpt?.includes("DE89370400440532013000"), false);
    assert.equal(evalRunaway.sanitizedEvents[0]!.promptExcerpt?.includes("[REDACTED:IBAN]"), true);

    // Clean session passes with exitCode 0
    const cleanEvents = parseTranscriptJsonl(readFileSync(join(ROOT, "fixtures/claude-session-clean.jsonl"), "utf8"));
    const evalClean = evaluateCircuit(cleanEvents, getPresetProfile("solo"));
    assert.equal(evalClean.verdict, "PASS");
    assert.equal(evalClean.exitCode, 0);
    assert.equal(evalClean.state, "CLOSED");
  });

  it("4. redacts Luhn PAN, MOD-97 IBAN, JWT, and dynamically built API keys with zero ReDoS", () => {
    // Synthesize test credential patterns at runtime (zero static GH013 literals in repo)
    const fakeAnthropic = ["sk", "ant", "api03", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4"].join("-");
    const fakeGithub = ["ghp", "1234567890abcdef1234567890abcdef1234"].join("_");
    const fakeAws = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
    const jwtHdr = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const jwtPay = Buffer.from(JSON.stringify({ sub: "user_123" })).toString("base64url");
    const fakeJwt = `${jwtHdr}.${jwtPay}.signature1234567890`;

    const sample = [
      `card=4532-0151-1283-0366`,
      `notcard=1735459200123456`,
      `iban=DE89 3704 0044 0532 0130 00`,
      `badiban=DE00 3704 0044 0532 0130 00`,
      `ant=${fakeAnthropic}`,
      `gh=${fakeGithub}`,
      `aws=${fakeAws}`,
      `jwt=${fakeJwt}`,
      `db=postgres://admin:supersecret@db.internal:5432/prod`,
      `safe=dev@example.com real=alice@acme.io`,
    ].join(" | ");

    assert.equal(isValidLuhnCard("4532-0151-1283-0366"), true);
    assert.equal(isValidLuhnCard("1735459200123456"), false);
    assert.equal(isValidIban("DE89 3704 0044 0532 0130 00"), true);
    assert.equal(isValidIban("DE00 3704 0044 0532 0130 00"), false);

    const res = redactText(sample);
    assert.equal(res.clean, false);
    assert.ok(res.redacted.includes("[REDACTED:PAYMENT_CARD]"));
    assert.ok(res.redacted.includes("notcard=1735459200123456"), "Must preserve non-Luhn numeric ID");
    assert.ok(res.redacted.includes("[REDACTED:IBAN]"));
    assert.ok(res.redacted.includes("badiban=DE00 3704 0044 0532 0130 00"), "Must preserve invalid MOD-97 IBAN");
    assert.ok(res.redacted.includes("[REDACTED:ANTHROPIC_KEY]"));
    assert.ok(res.redacted.includes("[REDACTED:GITHUB_TOKEN]"));
    assert.ok(res.redacted.includes("[REDACTED:AWS_KEY]"));
    assert.ok(res.redacted.includes("[REDACTED:JWT]"));
    assert.ok(res.redacted.includes("[REDACTED:DB_URI]"));
    assert.ok(res.redacted.includes("dev@example.com"), "Must preserve RFC 2606 example.com");
    assert.ok(res.redacted.includes("[REDACTED:EMAIL]"));
    assert.equal(verifyZeroLeak(res.redacted), true, "Redacted text must pass verifyZeroLeak()");

    // Zero-ReDoS adversarial input benchmark (< 100ms for 20KB repetitive input)
    const t0 = performance.now();
    const evil = "sk-ant-" + "a".repeat(20_000) + " " + "4".repeat(5_000);
    redactText(evil);
    const elapsedMs = performance.now() - t0;
    assert.ok(elapsedMs < 100, `DLP redactor took ${elapsedMs.toFixed(1)}ms on adversarial input (ReDoS risk)`);
  });

  it("5. chains SQLite WAL SHA-256 audit hashes, detects tampering, and neutralizes CWE-1236 CSV formulas", () => {
    const dir = mkdtempSync(join(tmpdir(), "burnclamp-wal-"));
    const dbPath = join(dir, "ledger.sqlite");
    try {
      const store = new WalAuditStore(dbPath);
      store.append({
        timestamp: "2026-12-29T08:00:00Z",
        eventType: "CIRCUIT_EVALUATION",
        sessionId: "sess-1",
        projectTag: "=CMD|' /C calc'!A0",
        clientTag: "+HYPERLINK(\"http://evil\")",
        model: "claude-sonnet-4-5",
        totalMicroUsd: 1_250_000n,
        verdict: "PASS",
        payload: { ok: true },
      });
      store.append({
        timestamp: "2026-12-29T08:05:00Z",
        eventType: "CIRCUIT_EVALUATION",
        sessionId: "sess-2",
        projectTag: "-2+3",
        clientTag: "@SUM(A1:A2)",
        model: "gpt-5",
        totalMicroUsd: 450_000n,
        verdict: "WARN",
        payload: { warn: true },
      });

      assert.equal(store.getTotalMicroUsd(), 1_700_000n);
      assert.equal(store.verifyAuditChain().valid, true);

      // Verify CWE-1236 formula neutralization
      const csv = store.exportCsv();
      assert.ok(csv.includes("'=CMD|' /C calc'!A0"), "Must neutralize leading =");
      assert.ok(csv.includes("'+HYPERLINK"), "Must neutralize leading +");
      assert.ok(csv.includes("'-2+3"), "Must neutralize leading -");
      assert.ok(csv.includes("'@SUM(A1:A2)"), "Must neutralize leading @");
      assert.equal(sanitizeCsvCell("  =1+1"), "'  =1+1");
      store.close();

      // Simulate direct DB tamper attack -> verifyAuditChain must fail closed!
      const rawDb = new DatabaseSync(dbPath);
      rawDb.exec("UPDATE audit_chain SET total_micro_usd = '1' WHERE seq = 1");
      rawDb.close();

      const storeAfterTamper = new WalAuditStore(dbPath);
      const check = storeAfterTamper.verifyAuditChain();
      assert.equal(check.valid, false);
      assert.equal(check.brokenAtSeq, 1);
      assert.match(check.reason, /SHA-256 tamper detected/i);
      storeAfterTamper.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
