# BurnClamp — Local-First BYOK AI Agent & MCP FinOps Circuit-Breaker

**Stop paying `$79–$1,200/mo` for cloud LLM FinOps SaaS — and stop waking up to `$500+` Claude Code, Cursor & MCP token bills.**

[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg)](./LICENSE)
[![Node.js >= 24](https://img.shields.io/badge/Node.js-%3E%3D24%20(0%20Deps)-38bdf8.svg)](./package.json)
[![BigInt Micro-USD](https://img.shields.io/badge/Math-BigInt%201e--6%20USD-f59e0b.svg)](./src/core/microcent-ledger.ts)
[![Strict CSP Offline](https://img.shields.io/badge/Studio-Strict%20CSP%20Offline-a855f7.svg)](./docs/index.html)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-ngrey9-burnclamp-ae224cca/badge.svg)](https://www.tensorblock.co/mcp/servers/github-ngrey9-burnclamp-ae224cca)


- **Live Offline Strict-CSP Configurator & MCP X-Ray:** [https://ngrey9.github.io/burnclamp/](https://ngrey9.github.io/burnclamp/) (`connect-src 'none'`, `0` telemetry, `0` uploads)
- **Zero-Dependency Runtime:** Pure Node.js `>= 24` TypeScript + built-in `node:sqlite` WAL (`"dependencies": {}`) + non-root Alpine `Dockerfile`
- **Live Polar.sh USD Checkout (Instant License Key + Reproducible `.zip` + `.sha256` · 14-Day Refund):**
  - **Solo Builder Pack (`$9 USD` one-time · `BCLAMP-SOLO-`, 3 activations):** [https://buy.polar.sh/polar_cl_pU3ngu6wN1TKhyR8FjNNkXLnlZWBPOpqKQ74B48V3yM](https://buy.polar.sh/polar_cl_pU3ngu6wN1TKhyR8FjNNkXLnlZWBPOpqKQ74B48V3yM)
  - **Agency Chargeback Pack (`$19 USD` one-time · `BCLAMP-AGENCY-`, 10 activations):** [https://buy.polar.sh/polar_cl_Q3N77m9KDWeIUmbHWWhPd9IZoivWlhNEWR94H0sZx3h](https://buy.polar.sh/polar_cl_Q3N77m9KDWeIUmbHWWhPd9IZoivWlhNEWR94H0sZx3h)
  - **Startup FinOps & Compliance Pack (`$39 USD` one-time · `BCLAMP-TEAM-`, 50 activations):** [https://buy.polar.sh/polar_cl_ip6Q4liImTa6AukpEtmfyLCRT2JBkiQ6raHj50oRIyj](https://buy.polar.sh/polar_cl_ip6Q4liImTa6AukpEtmfyLCRT2JBkiQ6raHj50oRIyj)
  - **All-in-One Bundle — MCP Security + FinOps (`$49 USD` one-time · Save `$48` / `$97` value: BurnClamp Team + PinFence SecOps + DataExit Starter, 6 instant benefits):** [https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC](https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC)
- **Customer Licenses & Invoices:** [Polar.sh Customer Portal](https://polar.sh/ngrey9-studio/portal) · [VeriStack Studio](https://ngrey9.github.io/veristack-studio/)

---

## Why BurnClamp?

1. **MCP Tool-Definition Bloat:** Connecting 5–6 MCP servers (GitHub, Notion, Firecrawl, Linear, Playwright) injects **60,000–85,000+ upfront tokens** into *every turn* before you type a word.
2. **Silent Agent Loops & 5-Min Prompt-Cache TTL Cliffs:** Unattended agent retries and 5-minute idle cache expirations quietly multiply session spend 5–10×.
3. **1/10th SaaS Cost Without Telemetry Lock-In:** Incumbent FinOps & observability SaaS (`Costory €250–€1,200/mo`, `Vantage $200/mo`, `Oodle AI $200+/mo`, `Langfuse Pro $199/mo`, `Helicone Pro $79/mo+`) charge recurring monthly taxes and ingest your metadata. BurnClamp runs **100% locally** under MIT (`$0` forever) with optional **`$9 / $19 / $39` one-time** customizable Pro Packs.

---

## 1-Command Quickstart (Node 24 · Zero `npm install`)

```bash
# 1. X-Ray an MCP config & emit a pruned .mcp.pruned.json cutting 40-85% upfront token tax
node src/cli.ts xray fixtures/mcp-bloated-6servers.json --model claude-sonnet-4-5 --emit-pruned .mcp.pruned.json --format md

# 2. Generate a customizable policy for your workflow (solo | agency | compliance | ci-fleet)
node src/cli.ts init --profile agency --project client-portal --client acme-corp --out burnclamp.policy.json

# 3. Run the deterministic circuit-breaker against a session transcript (exit 0 = PASS, exit 2 = TRIPPED)
node src/cli.ts guard fixtures/claude-session-runaway.jsonl --policy profiles/agency.policy.json --db ledger.sqlite --format md

# 4. Export CWE-1236 formula-safe CSV chargeback ledger & verify SHA-256 tamper-evident chain
node src/cli.ts report --db ledger.sqlite --format csv --out chargeback.csv
node src/cli.ts audit-verify --db ledger.sqlite
```

### Run via Docker / GHCR (Non-Root Alpine · MCP `stdio` Default · Read-Only Friendly)

```bash
# Run as an isolated local stdio MCP server (Glama & Official MCP Registry OCI image)
docker run -i --rm --network none ghcr.io/ngrey9/burnclamp:v1.0.0

# Or build locally and run the CLI X-Ray command
docker build -t burnclamp .
docker run --rm -v "$(pwd)/fixtures:/data:ro" burnclamp node src/cli.ts xray /data/mcp-bloated-6servers.json --format md
```

### Connect Native `stdio` MCP Server (Claude Desktop / Cursor / Claude Code)

Exposes `burnclamp_budget_status` and `burnclamp_audit_mcp_config` over JSON-RPC 2.0 (`NDJSON` & `Content-Length`):

```json
{
  "mcpServers": {
    "burnclamp": {
      "command": "node",
      "args": ["/absolute/path/to/burnclamp/src/mcp-server.ts"]
    }
  }
}
```

---

## 4 Built-In Customizable Profiles (`profiles/*.policy.json`)

| Profile | Hard Spend Caps (`BigInt`) | MCP Bloat Guard | Loop & Cache Fuse | DLP & Audit Mode |
| :--- | :--- | :--- | :--- | :--- |
| **`solo`** *("Ramen Hard-Stop")* | `$5/sess` · `$25/day` · `$120/mo` | Max `4.5k` tok/server · `15k` total | `4` identical/60s · `300s` cache-TTL warn | API keys, Luhn PAN, MOD-97 IBAN redacted |
| **`agency`** *("Client Chargeback")* | `$10/sess` · `$40/day` · `$250/mo` | Max `6k` tok/server · blocks `filesystem` | `4` identical/60s · `100` calls/sess | **Trip on secret/PII leak** + CWE-1236 Client CSV |
| **`compliance`** *("EU Zero-Cloud")* | `$15/sess` · `$75/day` · `$600/mo` (`EUR`) | Allowlist `dataexit-eu-act`, `craguard` | `3` identical/60s · `60` calls/sess | Full Luhn/IBAN/Email trip + SHA-256 WAL chain |
| **`ci-fleet`** *("Overnight Loop Fuse")* | `$2/PR` · `$15/day` · `$150/mo` | Max `3k` tok/server · blocks Notion/Slack/Figma | `3` identical/60s · `40` calls/PR | Strict `exit 2` CI gate on cap/loop/DLP breach |

---

## Transparent Open Core (`$0`) + Ultra-Low-Cost Pro Packs (`$9 / $19 / $39` One-Time)

The complete CLI, 32-model `BigInt` pricing engine, MCP X-Ray, circuit-breaker, DLP redactor, SQLite WAL SHA-256 audit store, native MCP server, Docker image, and offline browser studio are **MIT-licensed forever (`$0`)**.

Optional commercial **BurnClamp Pro Packs** are strictly isolated from this public MIT repo (`0` `pro-packs/` or commercial `.zip` files in public Git) and delivered as instant License Key + reproducible `.zip` + `.sha256` via **Polar.sh (Merchant of Record)** with a [14-day money-back guarantee](./docs/refund.html):

| Edition | One-Time Price | Target Buyer | Included Commercial Add-Ons & Live Polar.sh Checkout |
| :--- | :---: | :--- | :--- |
| **MIT Open Core** | **`$0` Forever** | All developers | Full CLI, MCP X-Ray, 4 profiles, DLP redactor, SQLite WAL SHA-256 ledger, stdio MCP server, Docker, offline configurator ([Live Studio](https://ngrey9.github.io/burnclamp/)) |
| **Solo Builder Pack** | **`$9 USD` Once** *(`BCLAMP-SOLO-` · 3 act.)* | Indie devs & Claude/Cursor users | Multi-IDE hook pack (Claude Code `PreToolUse`/`PostToolUse`, Cursor/Windsurf/Cline guide), 15 pre-tuned MCP server pruning recipes, 240s prompt-cache TTL alert watcher + `burnclamp-solo-v1.0.0.zip` (`80,035 B`) & `.sha256` · [Buy Solo Builder — $9 via Polar.sh](https://buy.polar.sh/polar_cl_pU3ngu6wN1TKhyR8FjNNkXLnlZWBPOpqKQ74B48V3yM) |
| **Agency Chargeback Pack** | **`$19 USD` Once** *(`BCLAMP-AGENCY-` · 10 act.)* | Agencies & AI studios | Everything in `$9` + multi-client retainer chargeback exporter (CWE-1236 CSV + printable HTML invoice), SSRF-hardened Slack/Discord/Teams alert router, n8n weekly margin workflow + `burnclamp-agency-v1.0.0.zip` (`85,772 B`) & `.sha256` · [Buy Agency Pack — $19 via Polar.sh](https://buy.polar.sh/polar_cl_Q3N77m9KDWeIUmbHWWhPd9IZoivWlhNEWR94H0sZx3h) |
| **Startup FinOps & Compliance Pack** | **`$39 USD` Once** *(`BCLAMP-TEAM-` · 50 act. + VAT/GST invoice)* | Startups, CTOs & EU FinOps teams | Everything in `$19` + SHA-pinned org GitHub Actions PR cost gate, custom ReDoS-checked DLP builder, SOC2/ISO27001/EU AI Act evidence pack, unified **BurnClamp + DataExit Kit + RunnerFuse** CFO rollup script + `burnclamp-team-v1.0.0.zip` (`90,428 B`) & `.sha256` · [Buy Startup Team — $39 via Polar.sh](https://buy.polar.sh/polar_cl_ip6Q4liImTa6AukpEtmfyLCRT2JBkiQ6raHj50oRIyj) |

> **Best Value — VeriStack MCP Security + FinOps All-in-One Bundle (`$49 USD` one-time · Save `$48` / 49% off `$97` value):** Includes **BurnClamp Startup FinOps Team (`$39`)** + **PinFence Startup SecOps & CI (`$39`)** + **DataExit EU Data Act Starter (`$19`)** with 6 instant Polar.sh benefits (3 license keys + 3 SHA-256 verified Pro `.zip` archives) · [Get All-in-One Bundle — $49 via Polar.sh](https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC)

> **Commercial Archive Integrity (`.zip` + `.sha256`):** Paid Pro Packs are delivered exclusively through Polar.sh File Download Benefit (kept strictly isolated from this MIT public repo). Verify your downloaded archive offline against these SHA-256 digests:
> - `burnclamp-solo-v1.0.0.zip` (`80,035 B`): `019aabb93bcd0c9c4475087d33cc0956810655b04f46c5b1d506a2c3575e9635`
> - `burnclamp-agency-v1.0.0.zip` (`85,772 B`): `21341862f65e93de7454ab6958737668e47ad58d650e611137b4c6ec1af89616`
> - `burnclamp-team-v1.0.0.zip` (`90,428 B`): `6f50387b9f2f717519029f09fbb010260a13facf453e047cc74479f5cf14bc5d`

---

## Automated Verification Suite

```bash
npm test
python tests/playwright-subpath-audit.py
```

---

## VeriStack 4-Pillar Local Guardrail Suite

All 4 local-first guardrails run with **0 runtime dependencies**, **Node.js 24+**, **Strict CSP offline browser workbenches**, **MIT Open Core**, and verified **Official MCP Registry** (`io.github.NGrey9/*`) + **GHCR** OCI images:

| Pillar | Focus | Offline Workbench | GitHub & Official MCP Registry |
| :--- | :--- | :--- | :--- |
| **BurnClamp** *(this repo)* | AI Agent & MCP FinOps · `BigInt` Micro-USD · Bloat X-Ray | [ngrey9.github.io/burnclamp/](https://ngrey9.github.io/burnclamp/) | `io.github.NGrey9/burnclamp` |
| **PinFence** | MCP Tool-Poisoning · `O(n)` Tag-Block Decoder · `mcp.lock.json` | [ngrey9.github.io/pinfence/](https://ngrey9.github.io/pinfence/) | [NGrey9/pinfence](https://github.com/NGrey9/pinfence) (`io.github.NGrey9/pinfence`) |
| **HookGuard** | 7-Scheme RFC 4231 HMAC Verifier · `20->100` Loopback Chaos | [ngrey9.github.io/hookguard/](https://ngrey9.github.io/hookguard/) | [NGrey9/hookguard](https://github.com/NGrey9/hookguard) (`io.github.NGrey9/hookguard`) |
| **RowFence** | 12 Postgres/Supabase RLS Rules · 4×4 Matrix · pgTAP Gen | [ngrey9.github.io/rowfence/](https://ngrey9.github.io/rowfence/) | [NGrey9/rowfence](https://github.com/NGrey9/rowfence) (`io.github.NGrey9/rowfence`) |

Explore all 14 local-first kits & 8 Official MCP Registry servers at **[VeriStack Studio](https://ngrey9.github.io/veristack-studio/)** or save `$48` with the **[$49 All-in-One Bundle (Polar.sh)](https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC)**.

## License & Transparency

Licensed under [MIT](./LICENSE) © 2026 Nguyen Thanh Nhan / VeriStack Studio (`NGrey9`). Architected and verified under human oversight with AI-assisted scaffolding and 100% deterministic offline test coverage.
