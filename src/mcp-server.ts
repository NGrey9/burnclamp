#!/usr/bin/env node
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateCircuit } from "./core/circuit-breaker.ts";
import { redactText, verifyZeroLeak } from "./core/dlp-redactor.ts";
import { auditMcpConfig } from "./core/mcp-xray.ts";
import { formatMoney } from "./core/microcent-ledger.ts";
import { getPresetProfile } from "./core/profiles.ts";
import type { TranscriptEvent } from "./core/types.ts";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const SERVER_INFO = {
  name: "burnclamp-mcp",
  version: "1.0.0",
};

const TOOLS = [
  {
    name: "burnclamp_budget_status",
    description:
      "Evaluate AI agent session token events against a BurnClamp FinOps profile (solo, agency, compliance, ci-fleet) using BigInt micro-USD math, detecting spend cap breaches, 5-min prompt-cache TTL cliffs, tool-call loops, and DLP secret leaks.",
    annotations: {
      title: "Evaluate BurnClamp Budget & Circuit Status",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      required: ["events"],
      properties: {
        profile: {
          type: "string",
          enum: ["solo", "agency", "compliance", "ci-fleet"],
          description: "Preset FinOps policy profile (default: solo)",
        },
        maxSessionUsd: {
          type: "string",
          description: "Optional override for session hard cap in USD (e.g. '5.00')",
        },
        events: {
          type: "array",
          description: "Session usage events with model, inputTokens, outputTokens, timestamp, and optional toolName/toolTarget/promptExcerpt",
          items: { type: "object" },
        },
      },
    },
  },
  {
    name: "burnclamp_audit_mcp_config",
    description:
      "X-Ray a claude_desktop_config.json, .cursor/mcp.json, .vscode/mcp.json, or raw tools/list JSON to measure per-server upfront context token bloat, BigInt monthly waste, and emit a pruned .mcp.pruned.json config.",
    annotations: {
      title: "X-Ray MCP Configuration Context Bloat",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      required: ["config"],
      properties: {
        config: {
          type: "object",
          description: "Parsed MCP config JSON object (mcpServers, servers, or tools)",
        },
        modelId: {
          type: "string",
          description: "Target model ID for monthly overhead calculation (default: claude-sonnet-4-5)",
        },
        profile: {
          type: "string",
          enum: ["solo", "agency", "compliance", "ci-fleet"],
          description: "Optional policy profile governing maxServerTokens & blocklists",
        },
      },
    },
  },
];

function jsonBigInt(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
}

export function handleJsonRpcMessage(req: JsonRpcRequest): Record<string, unknown> | null {
  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: req.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  // Notifications without id produce no response
  if (req.method === "notifications/initialized" || req.id === undefined) {
    return null;
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id: req.id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id: req.id, result: {} };
  }

  if (req.method === "tools/list") {
    return { jsonrpc: "2.0", id: req.id, result: { tools: TOOLS } };
  }

  if (req.method === "tools/call") {
    const params = req.params ?? {};
    const name = typeof params["name"] === "string" ? params["name"] : "";
    const args =
      typeof params["arguments"] === "object" && params["arguments"] !== null
        ? (params["arguments"] as Record<string, unknown>)
        : {};

    try {
      if (name === "burnclamp_budget_status") {
        const profileName = typeof args["profile"] === "string" ? args["profile"] : "solo";
        const base = getPresetProfile(profileName);
        const policy =
          typeof args["maxSessionUsd"] === "string"
            ? { ...base, budgets: { ...base.budgets, maxSessionUsd: args["maxSessionUsd"] } }
            : base;

        const rawEvents = Array.isArray(args["events"]) ? (args["events"] as TranscriptEvent[]) : [];
        const evaluation = evaluateCircuit(rawEvents, policy);
        const summary = {
          verdict: evaluation.verdict,
          state: evaluation.state,
          exitCode: evaluation.exitCode,
          profile: policy.profile,
          sessionSpendFormatted: formatMoney(evaluation.sessionMicroUsd, policy.currency, policy.eurRateBps, 4),
          sessionMicroUsd: evaluation.sessionMicroUsd,
          cacheMissWasteFormatted: formatMoney(
            evaluation.cacheMissWasteMicroUsd,
            policy.currency,
            policy.eurRateBps,
            4,
          ),
          dlpFindingsCount: evaluation.dlpFindingsCount,
          findings: evaluation.findings,
        };
        let serialized = jsonBigInt(summary);
        if (!verifyZeroLeak(serialized)) {
          serialized = redactText(serialized).redacted;
        }
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            content: [{ type: "text", text: serialized }],
            isError: false,
          },
        };
      }

      if (name === "burnclamp_audit_mcp_config") {
        const config = args["config"];
        const modelId = typeof args["modelId"] === "string" ? args["modelId"] : "claude-sonnet-4-5";
        const policy = typeof args["profile"] === "string" ? getPresetProfile(args["profile"]) : undefined;
        const report = auditMcpConfig(config, { modelId, policy });
        const serialized = jsonBigInt({
          ...report,
          monthlyOverheadFormatted: formatMoney(report.monthlyOverheadMicroUsd, "USD"),
          projectedSavingsFormatted: formatMoney(report.projectedSavingsMicroUsd, "USD"),
        });
        return {
          jsonrpc: "2.0",
          id: req.id,
          result: {
            content: [{ type: "text", text: serialized }],
            isError: false,
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id: req.id,
        error: { code: -32601, message: `Unknown tool: ${name}` },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id: req.id,
        result: {
          content: [{ type: "text", text: `BurnClamp tool error: ${(err as Error).message}` }],
          isError: true,
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id: req.id,
    error: { code: -32601, message: `Method not found: ${req.method}` },
  };
}

export function startStdioServer(): void {
  let buffer = Buffer.alloc(0);
  let useContentLength = false;

  const writeFrame = (payload: Record<string, unknown>): void => {
    const body = JSON.stringify(payload);
    if (useContentLength) {
      const len = Buffer.byteLength(body, "utf8");
      process.stdout.write(`Content-Length: ${len}\r\n\r\n${body}`);
    } else {
      process.stdout.write(`${body}\n`);
    }
  };

  const dispatch = (rawJson: string): void => {
    try {
      const parsed = JSON.parse(rawJson) as JsonRpcRequest;
      const response = handleJsonRpcMessage(parsed);
      if (response) writeFrame(response);
    } catch (err) {
      writeFrame({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: `Parse error: ${(err as Error).message}` },
      });
    }
  };

  process.stdin.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length > 0) {
      const asStr = buffer.toString("utf8");
      if (/^Content-Length:/i.test(asStr)) {
        useContentLength = true;
        const sepIdx = buffer.indexOf("\r\n\r\n");
        if (sepIdx === -1) return;
        const header = buffer.subarray(0, sepIdx).toString("utf8");
        const m = /Content-Length:\s*(\d+)/i.exec(header);
        if (!m) {
          buffer = buffer.subarray(sepIdx + 4);
          continue;
        }
        const contentLen = Number(m[1]);
        const bodyStart = sepIdx + 4;
        if (buffer.length < bodyStart + contentLen) return;
        const body = buffer.subarray(bodyStart, bodyStart + contentLen).toString("utf8");
        buffer = buffer.subarray(bodyStart + contentLen);
        dispatch(body);
      } else {
        const nlIdx = buffer.indexOf("\n");
        if (nlIdx === -1) return;
        const line = buffer.subarray(0, nlIdx).toString("utf8").trim();
        buffer = buffer.subarray(nlIdx + 1);
        if (line) dispatch(line);
      }
    }
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startStdioServer();
}
