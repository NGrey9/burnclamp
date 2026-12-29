# Changelog

## v1.0.0 — 2026-12-29

- Initial MIT Open Core release of **BurnClamp** (`@veristack/burnclamp`):
  - `microcent-ledger.ts`: `BigInt` micro-USD (`1e-6 USD`) pricing across 32 real Anthropic, OpenAI, Google Gemini, DeepSeek, xAI, Mistral, Qwen, Groq, and local Ollama models.
  - `mcp-xray.ts`: Offline MCP config (`claude_desktop_config.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, raw `tools/list`) token-bloat X-Ray, monthly overhead calculator, and `.mcp.pruned.json` generator.
  - `circuit-breaker.ts`: Hard session/daily/monthly `BigInt` spend caps, 5-minute prompt-cache TTL cliff detector, repeated tool-call loop fuse, and deterministic exit codes (`0` / `2` / `1`).
  - `dlp-redactor.ts`: Zero-ReDoS Luhn PAN, ISO 13616 MOD-97 IBAN, JWT, API key, private key, and DB URI redaction + `verifyZeroLeak()`.
  - `wal-audit-store.ts`: Built-in `node:sqlite` WAL tamper-evident SHA-256 audit hash chain + CWE-1236 formula-safe CSV exporter.
  - `cli.ts` (`init`, `xray`, `guard`, `report`, `audit-verify`) + native `stdio` JSON-RPC 2.0 `mcp-server.ts` + non-root Alpine `Dockerfile`.
  - `docs/`: Strict-CSP (`connect-src 'none'`) 4-tab Zero-Backend GitHub Pages Configurator & Pro Pack Previewer.
