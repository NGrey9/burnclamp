import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = resolve(fileURLToPath(import.meta.url), "..");
const ROOT = resolve(__dirname, "..");
const CLI = join(ROOT, "src", "cli.ts");
const MCP = join(ROOT, "src", "mcp-server.ts");

describe("BurnClamp CLI & Native stdio MCP Server E2E", () => {
  it("runs init, xray --emit-pruned, guard (exit 0 & exit 2), report CSV, and audit-verify", () => {
    const dir = mkdtempSync(join(tmpdir(), "burnclamp-cli-"));
    try {
      const policyPath = join(dir, "policy.json");
      const prunedPath = join(dir, ".mcp.pruned.json");
      const dbPath = join(dir, "ledger.sqlite");
      const csvPath = join(dir, "report.csv");

      // 1. init
      const initRes = spawnSync(process.execPath, [CLI, "init", "--profile", "agency", "--client", "acme", "--out", policyPath], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(initRes.status, 0, initRes.stderr);
      assert.equal(existsSync(policyPath), true);

      // 2. xray + pruned output
      const xrayRes = spawnSync(
        process.execPath,
        [CLI, "xray", "fixtures/mcp-bloated-6servers.json", "--policy", policyPath, "--emit-pruned", prunedPath, "--format", "json"],
        { cwd: ROOT, encoding: "utf8" },
      );
      assert.equal(xrayRes.status, 0, xrayRes.stderr);
      const xrayJson = JSON.parse(xrayRes.stdout);
      assert.ok(xrayJson.totalUpfrontTokens > 80_000);
      assert.equal(existsSync(prunedPath), true);
      const prunedObj = JSON.parse(readFileSync(prunedPath, "utf8"));
      assert.ok(Object.keys(prunedObj.mcpServers).length < 6);

      // 3. guard clean -> exit 0
      const cleanRes = spawnSync(
        process.execPath,
        [CLI, "guard", "fixtures/claude-session-clean.jsonl", "--profile", "solo", "--db", dbPath],
        { cwd: ROOT, encoding: "utf8" },
      );
      assert.equal(cleanRes.status, 0, cleanRes.stderr);

      // 4. guard runaway -> exit 2 (TRIPPED)
      const tripRes = spawnSync(
        process.execPath,
        [CLI, "guard", "fixtures/claude-session-runaway.jsonl", "--policy", policyPath, "--db", dbPath],
        { cwd: ROOT, encoding: "utf8" },
      );
      assert.equal(tripRes.status, 2, `Expected exit 2, got ${tripRes.status}: ${tripRes.stderr}`);
      const tripObj = JSON.parse(tripRes.stdout);
      assert.equal(tripObj.verdict, "TRIPPED");

      // 5. report CSV + audit-verify
      const repRes = spawnSync(process.execPath, [CLI, "report", "--db", dbPath, "--format", "csv", "--out", csvPath], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(repRes.status, 0, repRes.stderr);
      const csvText = readFileSync(csvPath, "utf8");
      assert.ok(csvText.includes("sess-clean-01"));
      assert.ok(csvText.includes("sess-runaway-01"));

      const verifyRes = spawnSync(process.execPath, [CLI, "audit-verify", "--db", dbPath], {
        cwd: ROOT,
        encoding: "utf8",
      });
      assert.equal(verifyRes.status, 0, verifyRes.stderr);
      assert.equal(JSON.parse(verifyRes.stdout).valid, true);

      // 6. unknown command -> exit 1
      const errRes = spawnSync(process.execPath, [CLI, "nonexistent"], { cwd: ROOT, encoding: "utf8" });
      assert.equal(errRes.status, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles live stdio MCP JSON-RPC 2.0 (initialize, tools/list, tools/call)", async () => {
    const child = spawn(process.execPath, [MCP], { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] });
    const responses: Array<Record<string, unknown>> = [];

    const done = new Promise<void>((resolveDone, rejectDone) => {
      let buf = "";
      child.stdout.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const ln of lines) {
          if (!ln.trim()) continue;
          responses.push(JSON.parse(ln));
          if (responses.length === 4) {
            child.stdin.end();
            resolveDone();
          }
        }
      });
      child.on("error", rejectDone);
      setTimeout(() => rejectDone(new Error(`MCP timeout; got ${responses.length} responses`)), 8000);
    });

    const send = (msg: Record<string, unknown>) => child.stdin.write(JSON.stringify(msg) + "\n");
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "burnclamp_audit_mcp_config",
        arguments: {
          modelId: "claude-sonnet-4-5",
          config: { mcpServers: { notion: { command: "npx" }, fetch: { command: "npx" } } },
        },
      },
    });
    send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "burnclamp_budget_status",
        arguments: {
          profile: "ci-fleet",
          events: [
            {
              timestamp: "2026-12-29T08:00:00Z",
              sessionId: "mcp-1",
              model: "claude-opus-4-1",
              inputTokens: 200_000,
              outputTokens: 5_000,
              promptExcerpt: "IBAN DE89370400440532013000",
            },
          ],
        },
      },
    });

    await done;
    child.kill();

    const init = responses.find((r) => r["id"] === 1) as { result: { serverInfo: { name: string } } };
    assert.equal(init.result.serverInfo.name, "burnclamp-mcp");

    const list = responses.find((r) => r["id"] === 2) as { result: { tools: Array<{ name: string }> } };
    assert.deepEqual(
      list.result.tools.map((t) => t.name),
      ["burnclamp_budget_status", "burnclamp_audit_mcp_config"],
    );

    const xrayCall = responses.find((r) => r["id"] === 3) as { result: { content: Array<{ text: string }> } };
    const xrayPayload = JSON.parse(xrayCall.result.content[0]!.text);
    assert.equal(xrayPayload.totalServers, 2);
    assert.ok(xrayPayload.prunedServers.includes("notion"));

    const budgetCall = responses.find((r) => r["id"] === 4) as { result: { content: Array<{ text: string }> } };
    const budgetText = budgetCall.result.content[0]!.text;
    assert.equal(budgetText.includes("DE89370400440532013000"), false, "MCP stdout must never leak raw IBAN");
    const budgetPayload = JSON.parse(budgetText);
    assert.equal(budgetPayload.verdict, "TRIPPED");
    assert.equal(budgetPayload.exitCode, 2);
  });
});
