(function initBurnClampStudio(globalObj) {
  "use strict";

  const MICRO_PER_USD = 1_000_000n;
  const ONE_MILLION = 1_000_000n;
  const HALF_MILLION = 500_000n;

  const MODELS = {
    "claude-sonnet-4-5": { context: 200000, input: 3_000_000n, cacheRead: 300_000n },
    "claude-opus-4-5": { context: 200000, input: 5_000_000n, cacheRead: 500_000n },
    "claude-opus-4-1": { context: 200000, input: 15_000_000n, cacheRead: 1_500_000n },
    "gpt-5": { context: 400000, input: 1_250_000n, cacheRead: 125_000n },
    "gemini-2.5-pro": { context: 1048576, input: 1_250_000n, cacheRead: 312_500n },
  };

  const BENCHMARKS = [
    { re: /notion/i, tools: 22, tokens: 18400, rec: "Scope to read-only pages/search or docs workspaces only" },
    { re: /firecrawl/i, tools: 14, tokens: 16200, rec: "Disable globally; load only during scraping sessions" },
    { re: /github/i, tools: 42, tokens: 21500, rec: "Use minimal PR/issue toolset or native gh CLI" },
    { re: /playwright|puppeteer/i, tools: 26, tokens: 12800, rec: "Move to project-scoped .mcp.json for UI QA repos" },
    { re: /linear|jira/i, tools: 28, tokens: 14600, rec: "Keep issue read/update tools; prune sprint-admin schemas" },
    { re: /stripe/i, tools: 24, tokens: 11900, rec: "Enable only in checkout repos with read-only allowlist" },
    { re: /postgres|supabase|sqlite/i, tools: 12, tokens: 6400, rec: "Keep schema-inspect + read-only query only" },
    { re: /slack|discord/i, tools: 18, tokens: 9200, rec: "Disable in coding sessions; incident workflows only" },
    { re: /filesystem/i, tools: 11, tokens: 3100, rec: "Redundant inside Claude Code / Cursor" },
    { re: /fetch|brave|search/i, tools: 4, tokens: 1800, rec: "Lean footprint; safe to keep enabled" },
  ];

  const XRAY_PRESETS = {
    bloated: {
      mcpServers: {
        github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] },
        notion: { command: "npx", args: ["-y", "@notionhq/notion-mcp-server"] },
        firecrawl: { command: "npx", args: ["-y", "firecrawl-mcp"] },
        linear: { command: "npx", args: ["-y", "@linear/mcp-server"] },
        playwright: { command: "npx", args: ["-y", "@playwright/mcp"] },
        fetch: { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] },
      },
    },
    agency: {
      mcpServers: {
        linear: { command: "npx", args: ["-y", "@linear/mcp-server"] },
        postgres: { command: "npx", args: ["-y", "@modelcontextprotocol/server-postgres"] },
        slack: { command: "npx", args: ["-y", "@modelcontextprotocol/server-slack"] },
        stripe: { command: "npx", args: ["-y", "@stripe/mcp"] },
        fetch: { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] },
      },
    },
    lean: {
      mcpServers: {
        fetch: { command: "npx", args: ["-y", "@modelcontextprotocol/server-fetch"] },
        burnclamp: { command: "node", args: ["src/mcp-server.ts"] },
      },
    },
  };

  const PROFILE_DEFAULTS = {
    solo: {
      project: "indie-app",
      client: "internal",
      currency: "USD",
      sessionCap: 5,
      dailyCap: 25,
      monthlyCap: 120,
      maxServerTokens: 4500,
      loopLimit: 4,
      tripDlp: false,
      dlpCards: true,
      dlpIbans: true,
      dlpEmails: false,
    },
    agency: {
      project: "client-portal",
      client: "client-acme",
      currency: "USD",
      sessionCap: 10,
      dailyCap: 40,
      monthlyCap: 250,
      maxServerTokens: 6000,
      loopLimit: 4,
      tripDlp: true,
      dlpCards: true,
      dlpIbans: true,
      dlpEmails: true,
    },
    compliance: {
      project: "eu-core-platform",
      client: "eu-regulated-org",
      currency: "EUR",
      sessionCap: 15,
      dailyCap: 75,
      monthlyCap: 600,
      maxServerTokens: 5000,
      loopLimit: 3,
      tripDlp: true,
      dlpCards: true,
      dlpIbans: true,
      dlpEmails: true,
    },
    "ci-fleet": {
      project: "ci-autofix-runner",
      client: "ci-automation",
      currency: "USD",
      sessionCap: 2,
      dailyCap: 15,
      monthlyCap: 150,
      maxServerTokens: 3000,
      loopLimit: 3,
      tripDlp: true,
      dlpCards: true,
      dlpIbans: true,
      dlpEmails: true,
    },
  };

  const SAAS_PLANS = {
    "costory-starter": { name: "Costory Starter (€250/mo)", monthlyUsdCents: 27200n },
    "costory-team": { name: "Costory Team (€600/mo)", monthlyUsdCents: 65200n },
    "vantage-business": { name: "Vantage Business ($200/mo)", monthlyUsdCents: 20000n },
    "oodle-launch": { name: "Oodle AI Launch ($200/mo)", monthlyUsdCents: 20000n },
    "langfuse-pro": { name: "Langfuse Pro ($199/mo)", monthlyUsdCents: 19900n },
    "helicone-pro": { name: "Helicone Pro ($79/mo)", monthlyUsdCents: 7900n },
  };

  const PRO_SAMPLES = {
    "solo-recipes": JSON.stringify(
      {
        pack: "BurnClamp Solo Builder Pack ($9 one-time)",
        recipesIncluded: 15,
        sampleRecipes: {
          github: {
            baselineTokens: 21500,
            prunedTokens: 2900,
            reductionPercent: 86,
            keepTools: ["get_pull_request", "list_issues", "create_issue_comment"],
            recommendation: "Delegate git diff/status/log to local CLI; keep only GitHub API PR tools.",
          },
          notion: {
            baselineTokens: 18400,
            prunedTokens: 2400,
            reductionPercent: 87,
            keepTools: ["search_pages", "get_page_content"],
            recommendation: "Load only in docs/spec repositories via project-scoped .mcp.json.",
          },
        },
      },
      null,
      2,
    ),
    "solo-hook": [
      "// Sanitized preview from BurnClamp Solo Builder Pack ($9)",
      "// .claude/settings.json hook -> hooks/burnclamp-claude-hook.mjs",
      'import { evaluateCircuit, parseTranscriptJsonl } from "burnclamp";',
      "",
      "// Reads Claude Code PreToolUse / PostToolUse JSON payload on stdin.",
      "// Exits 2 (hard-blocks next tool call) if session BigInt spend exceeds cap",
      "// or if identical (toolName, filePath) repeats >= N times in 60s.",
      'if (result.exitCode === 2) {',
      '  process.stderr.write("[BurnClamp] CIRCUIT OPEN: " + result.findings[0].message + "\\n");',
      "  process.exit(2);",
      "}",
    ].join("\n"),
    "agency-csv": [
      "client_tag,project_tag,sessions,input_tokens,output_tokens,spend_usd,retainer_cap_usd,remaining_usd,margin_status",
      "client-acme,client-portal,18,1420000,198000,14.82,250.00,235.18,HEALTHY",
      "client-nordic,shopify-xrechnung,9,680000,94000,7.14,150.00,142.86,HEALTHY",
      "'=SUM(A1:A2),formula-injection-neutralized,1,12000,900,0.05,50.00,49.95,SAFE_CWE_1236",
    ].join("\n"),
    "team-rollup": JSON.stringify(
      {
        pack: "BurnClamp Startup FinOps & Compliance Pack ($39 one-time)",
        reportType: "UNIFIED_CFO_FINOPS_ROLLUP_V1",
        period: "2026-12",
        currency: "EUR",
        streams: {
          aiAgentAndMcpSpend: { source: "BurnClamp SQLite WAL", totalEur: "184.20", sha256Verified: true },
          githubActionsCiSpend: { source: "RunnerFuse BigInt Ledger", totalEur: "92.40", loopsBlocked: 4 },
          euDataActArt29EgressExposure: { source: "DataExit Kit Audit", reclaimableWaiverEur: "10800.00" },
        },
        saasReplacedMonthlyEur: "600.00",
      },
      null,
      2,
    ),
  };

  function formatUsdMicro(microUsd) {
    const neg = microUsd < 0n;
    const abs = neg ? -microUsd : microUsd;
    const cents = (abs + 5000n) / 10000n;
    const whole = cents / 100n;
    const frac = (cents % 100n).toString().padStart(2, "0");
    return (neg ? "-" : "") + "$" + whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + frac;
  }

  function formatUsdCents(cents) {
    return formatUsdMicro(cents * 10000n);
  }

  function estimateTokens(value) {
    const s = typeof value === "string" ? value : JSON.stringify(value);
    if (!s) return 0;
    const structural = (s.match(/[{}\[\]":,]/g) || []).length;
    return Math.max(1, Math.ceil((s.length + Math.floor(structural * 0.35)) / 3.7));
  }

  function auditMcpBrowser(rawObj, modelId, maxServerTokens) {
    const model = MODELS[modelId] || MODELS["claude-sonnet-4-5"];
    const limit = typeof maxServerTokens === "number" ? maxServerTokens : 6000;
    let format = "claude_mcp_servers";
    let entries;
    if (rawObj && typeof rawObj === "object" && rawObj.mcpServers && typeof rawObj.mcpServers === "object") {
      format = "claude_mcp_servers";
      entries = rawObj.mcpServers;
    } else if (rawObj && typeof rawObj === "object" && rawObj.servers && typeof rawObj.servers === "object") {
      format = "vscode_servers";
      entries = rawObj.servers;
    } else if (rawObj && Array.isArray(rawObj.tools)) {
      format = "raw_tools_list";
      entries = { "mcp-server": { tools: rawObj.tools } };
    } else {
      throw new Error('Expected JSON object with "mcpServers", "servers", or "tools".');
    }

    const turnsPerMonth = 25n * 60n; // 60 sessions * 25 turns
    const uncachedTurns = 300n; // 20%
    const cachedTurns = turnsPerMonth - uncachedTurns;
    const calcMonthly = (toks) => {
      const t = BigInt(toks);
      const u = (t * uncachedTurns * model.input + HALF_MILLION) / ONE_MILLION;
      const c = (t * cachedTurns * model.cacheRead + HALF_MILLION) / ONE_MILLION;
      return u + c;
    };

    const servers = [];
    const prunedMap = {};
    let keptCount = 0;
    let prunedCount = 0;

    for (const [name, cfg] of Object.entries(entries)) {
      const entry = cfg && typeof cfg === "object" ? cfg : {};
      let tokens;
      let toolCount;
      let rec;
      if (Array.isArray(entry.tools) && entry.tools.length > 0) {
        toolCount = entry.tools.length;
        tokens = entry.tools.reduce((acc, t) => acc + estimateTokens(t), 0);
        rec = tokens > limit ? "Prune verbose tool descriptions or scope per-repo" : "Lean exact schema";
      } else {
        const hay = name + " " + String(entry.command || "") + " " + (Array.isArray(entry.args) ? entry.args.join(" ") : "");
        const hit = BENCHMARKS.find((b) => b.re.test(hay));
        if (hit) {
          toolCount = hit.tools;
          tokens = hit.tokens;
          rec = hit.rec;
        } else {
          toolCount = 6;
          tokens = Math.max(1200, estimateTokens(entry) * 14);
          rec = "Attach tools/list JSON for exact measurement";
        }
      }
      const bloated = tokens > limit;
      const warn = !bloated && tokens > Math.floor(limit * 0.65);
      const status = bloated ? "BLOATED" : warn ? "WARN" : "OK";
      servers.push({
        serverName: name,
        toolCount,
        tokens,
        sharePct: Number(((tokens / model.context) * 100).toFixed(1)),
        monthlyMicroUsd: calcMonthly(tokens),
        status,
        rec,
      });
      if (!bloated) {
        keptCount += 1;
        prunedMap[name] = entry;
      } else {
        prunedCount += 1;
      }
    }

    servers.sort((a, b) => b.tokens - a.tokens);
    const totalTokens = servers.reduce((a, s) => a + s.tokens, 0);
    const totalTools = servers.reduce((a, s) => a + s.toolCount, 0);
    const keptTokens = servers.filter((s) => s.status !== "BLOATED").reduce((a, s) => a + s.tokens, 0);
    const monthlyOverheadMicroUsd = calcMonthly(totalTokens);
    const keptMonthlyMicroUsd = calcMonthly(keptTokens);
    const savingsMicroUsd = monthlyOverheadMicroUsd > keptMonthlyMicroUsd ? monthlyOverheadMicroUsd - keptMonthlyMicroUsd : 0n;
    const savingsPct = totalTokens > 0 ? Math.round(((totalTokens - keptTokens) / totalTokens) * 100) : 0;
    const bloatScore = Math.min(100, Math.round((totalTokens / Math.max(1, model.context * 0.4)) * 100));
    const prunedConfig = format === "vscode_servers" ? { servers: prunedMap } : { mcpServers: prunedMap };

    return {
      format,
      context: model.context,
      totalTokens,
      totalTools,
      sharePct: Number(((totalTokens / model.context) * 100).toFixed(1)),
      bloatScore,
      monthlyOverheadMicroUsd,
      savingsMicroUsd,
      savingsPct,
      keptCount,
      prunedCount,
      servers,
      prunedConfig,
    };
  }

  function calculateSaasRoiCents(saasKey, tierUsd, monthlyTokenWasteUsd) {
    const plan = SAAS_PLANS[saasKey] || SAAS_PLANS["costory-starter"];
    const saas12mCents = plan.monthlyUsdCents * 12n;
    const saas36mCents = plan.monthlyUsdCents * 36n;
    const bcCents = BigInt(tierUsd) * 100n;
    const tokenSaved12mCents = BigInt(monthlyTokenWasteUsd) * 100n * 12n;
    const saasSaved12mCents = saas12mCents > bcCents ? saas12mCents - bcCents : 0n;
    const netTotal12mCents = saasSaved12mCents + tokenSaved12mCents;
    const reductionPct = saas12mCents > 0n ? Number(((saas12mCents - bcCents) * 1000n) / saas12mCents) / 10 : 0;
    const monthlyCombined = plan.monthlyUsdCents + BigInt(monthlyTokenWasteUsd) * 100n;
    const paybackDays = monthlyCombined > 0n ? Math.max(1, Number((bcCents * 30n + monthlyCombined - 1n) / monthlyCombined)) : 1;
    const barPct = saas12mCents > 0n ? Math.max(1, Math.min(100, Number((bcCents * 100n) / saas12mCents))) : 1;
    return {
      saasName: plan.name,
      saas12mCents,
      saas36mCents,
      bcCents,
      netTotal12mCents,
      reductionPct,
      paybackDays,
      barPct,
    };
  }

  function buildArtifacts(profileName, cfg) {
    const policy = {
      schemaVersion: "1.0.0",
      profile: profileName,
      projectTag: cfg.project || "my-app",
      clientTag: cfg.client || "internal",
      currency: cfg.currency,
      eurRateBps: 9200,
      budgets: {
        maxSessionUsd: cfg.sessionCap.toFixed(2),
        maxDailyUsd: cfg.dailyCap.toFixed(2),
        maxMonthlyUsd: cfg.monthlyCap.toFixed(2),
        warnAtPercent: 75,
      },
      mcpXray: {
        maxServerTokens: cfg.maxServerTokens,
        maxTotalToolTokens: cfg.maxServerTokens * 3,
        maxSingleToolTokens: 350,
        allowedServers: [],
        blockedServers: profileName === "ci-fleet" ? ["notion", "slack", "figma", "firecrawl"] : [],
      },
      loopFuse: {
        maxIdenticalToolCalls: cfg.loopLimit,
        windowSeconds: 60,
        maxTotalToolCallsPerSession: profileName === "ci-fleet" ? 40 : 80,
        cacheTtlSeconds: 300,
        minContextTokensForCacheWarn: 5000,
      },
      dlp: {
        enabled: true,
        tripOnSecretLeak: cfg.tripDlp,
        redactEmails: cfg.dlpEmails,
        redactPaymentCards: cfg.dlpCards,
        redactIbans: cfg.dlpIbans,
      },
    };

    const claudeHook = {
      hooks: {
        PostToolUse: [
          {
            matcher: "*",
            hooks: [
              {
                type: "command",
                command: "node ./burnclamp/src/cli.ts guard ./.claude/current-session.jsonl --policy ./burnclamp.policy.json",
              },
            ],
          },
        ],
      },
    };

    const dockerCompose = [
      "services:",
      "  burnclamp:",
      "    image: ghcr.io/ngrey9/burnclamp:1.0.0",
      "    read_only: true",
      "    network_mode: none",
      "    volumes:",
      "      - ./burnclamp.policy.json:/etc/burnclamp/policy.json:ro",
      "      - ./transcripts:/data/transcripts:ro",
      "      - ./ledger:/data/ledger",
      '    command: ["guard", "/data/transcripts/session.jsonl", "--policy", "/etc/burnclamp/policy.json", "--db", "/data/ledger/burnclamp.sqlite"]',
    ].join("\n");

    const gha = [
      "name: BurnClamp AI Spend & Loop Gate",
      "on: [pull_request]",
      "permissions:",
      "  contents: read",
      "jobs:",
      "  burnclamp-gate:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683 # v4.2.2",
      "      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0",
      "        with:",
      '          node-version: "24"',
      "      - name: Enforce BurnClamp Hard Cap & Loop Fuse",
      "        run: node src/cli.ts guard fixtures/claude-session-clean.jsonl --policy burnclamp.policy.json",
    ].join("\n");

    return {
      policy: { filename: "burnclamp.policy.json", content: JSON.stringify(policy, null, 2) + "\n" },
      "claude-hook": { filename: "claude-settings.json", content: JSON.stringify(claudeHook, null, 2) + "\n" },
      docker: { filename: "docker-compose.yml", content: dockerCompose + "\n" },
      gha: { filename: "burnclamp-ci.yml", content: gha + "\n" },
    };
  }

  globalObj.__burnclampStudioEngine = {
    auditMcpBrowser,
    calculateSaasRoiCents,
    buildArtifacts,
    formatUsdMicro,
    formatUsdCents,
    XRAY_PRESETS,
    PROFILE_DEFAULTS,
  };

  if (typeof document === "undefined") {
    return;
  }

  function triggerDownload(filename, text) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const tabBtns = Array.from(document.querySelectorAll("[data-tab]"));
    const panels = Array.from(document.querySelectorAll("[data-panel]"));

    tabBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-tab");
        tabBtns.forEach((b) => b.setAttribute("aria-selected", String(b === btn)));
        panels.forEach((p) => {
          const match = p.getAttribute("data-panel") === target;
          p.classList.toggle("is-hidden", !match);
        });
      });
    });

    // --- Tab 1: MCP Bloat X-Ray ---
    const xrayInput = document.getElementById("xray-input");
    const xrayModel = document.getElementById("xray-model");
    const xrayError = document.getElementById("xray-error");
    const flameList = document.getElementById("xray-flame-list");
    const xrayFeedback = document.getElementById("xray-feedback");
    let lastPrunedText = "{}";

    function renderXray() {
      if (!xrayInput || !xrayModel || !flameList || !xrayError) return;
      try {
        const parsed = JSON.parse(xrayInput.value);
        const rep = auditMcpBrowser(parsed, xrayModel.value, 6000);
        xrayError.classList.add("is-hidden");
        xrayError.textContent = "";
        lastPrunedText = JSON.stringify(rep.prunedConfig, null, 2) + "\n";

        document.getElementById("kpi-xray-tokens").textContent = rep.totalTokens.toLocaleString("en-US") + " tok";
        document.getElementById("kpi-xray-share").textContent = rep.sharePct + "% of " + (rep.context / 1000) + "k window";
        document.getElementById("kpi-xray-monthly").textContent = formatUsdMicro(rep.monthlyOverheadMicroUsd);
        document.getElementById("kpi-xray-score").textContent = "Bloat Score: " + rep.bloatScore + " / 100";
        document.getElementById("kpi-xray-savings").textContent = formatUsdMicro(rep.savingsMicroUsd);
        document.getElementById("kpi-xray-pct").textContent = "-" + rep.savingsPct + "% upfront tokens";
        document.getElementById("kpi-xray-kept").textContent = rep.keptCount + " kept / " + rep.prunedCount + " pruned";
        document.getElementById("kpi-xray-tools").textContent = rep.totalTools + " tools audited";

        flameList.textContent = "";
        const maxBar = Math.max(1000, rep.servers.length > 0 ? rep.servers[0].tokens : 1000);
        rep.servers.forEach((s) => {
          const row = document.createElement("div");
          row.className = "flame-row";

          const head = document.createElement("div");
          head.className = "flame-head";

          const nameSpan = document.createElement("span");
          nameSpan.className = "flame-name";
          nameSpan.textContent = s.serverName + " ";

          const badge = document.createElement("span");
          badge.className = "badge badge-" + s.status.toLowerCase();
          badge.textContent = s.status;
          nameSpan.appendChild(badge);

          const meta = document.createElement("span");
          meta.className = "flame-meta";
          meta.textContent = s.tokens.toLocaleString("en-US") + " tok (" + s.toolCount + " tools) · " + formatUsdMicro(s.monthlyMicroUsd) + "/mo";

          head.appendChild(nameSpan);
          head.appendChild(meta);

          const prog = document.createElement("progress");
          prog.className = "flame-bar status-" + s.status.toLowerCase();
          prog.value = s.tokens;
          prog.max = maxBar;
          prog.setAttribute("aria-label", s.serverName + " token usage");

          const rec = document.createElement("div");
          rec.className = "flame-rec";
          rec.textContent = s.rec;

          row.appendChild(head);
          row.appendChild(prog);
          row.appendChild(rec);
          flameList.appendChild(row);
        });
      } catch (err) {
        xrayError.textContent = "Invalid MCP JSON: " + err.message;
        xrayError.classList.remove("is-hidden");
      }
    }

    const xrayPresetBtns = Array.from(document.querySelectorAll("[data-xray-preset]"));
    xrayPresetBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-xray-preset");
        xrayPresetBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
        xrayInput.value = JSON.stringify(XRAY_PRESETS[key], null, 2);
        renderXray();
      });
    });

    xrayInput.value = JSON.stringify(XRAY_PRESETS.bloated, null, 2);
    document.getElementById("btn-run-xray").addEventListener("click", renderXray);
    xrayModel.addEventListener("change", renderXray);
    document.getElementById("btn-download-pruned").addEventListener("click", () => {
      triggerDownload(".mcp.pruned.json", lastPrunedText);
      xrayFeedback.textContent = "Downloaded .mcp.pruned.json";
    });
    document.getElementById("btn-copy-pruned").addEventListener("click", () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(lastPrunedText).then(() => {
          xrayFeedback.textContent = "Copied pruned JSON";
        });
      }
    });
    renderXray();

    // --- Tab 2: 4-Profile Policy Customizer ---
    let activeProfile = "solo";
    let activeArtifact = "policy";
    let currentArtifacts = {};

    const polProject = document.getElementById("pol-project");
    const polClient = document.getElementById("pol-client");
    const polCurrency = document.getElementById("pol-currency");
    const polSession = document.getElementById("pol-session-cap");
    const polDaily = document.getElementById("pol-daily-cap");
    const polMonthly = document.getElementById("pol-monthly-cap");
    const polServerTokens = document.getElementById("pol-server-tokens");
    const polLoopLimit = document.getElementById("pol-loop-limit");
    const polTripDlp = document.getElementById("pol-trip-dlp");
    const polDlpCards = document.getElementById("pol-dlp-cards");
    const polDlpIbans = document.getElementById("pol-dlp-ibans");
    const polDlpEmails = document.getElementById("pol-dlp-emails");
    const artifactPre = document.getElementById("policy-artifact-preview");
    const policyFeedback = document.getElementById("policy-feedback");

    function renderPolicy() {
      const cfg = {
        project: polProject.value.trim(),
        client: polClient.value.trim(),
        currency: polCurrency.value,
        sessionCap: Number(polSession.value),
        dailyCap: Number(polDaily.value),
        monthlyCap: Number(polMonthly.value),
        maxServerTokens: Number(polServerTokens.value),
        loopLimit: Number(polLoopLimit.value),
        tripDlp: polTripDlp.checked,
        dlpCards: polDlpCards.checked,
        dlpIbans: polDlpIbans.checked,
        dlpEmails: polDlpEmails.checked,
      };
      document.getElementById("val-session-cap").textContent = "$" + cfg.sessionCap.toFixed(2);
      document.getElementById("val-daily-cap").textContent = "$" + cfg.dailyCap.toFixed(2);
      document.getElementById("val-monthly-cap").textContent = "$" + cfg.monthlyCap.toFixed(2);
      document.getElementById("val-server-tokens").textContent = cfg.maxServerTokens.toLocaleString("en-US") + " tok";
      document.getElementById("val-loop-limit").textContent = cfg.loopLimit + " calls";
      currentArtifacts = buildArtifacts(activeProfile, cfg);
      artifactPre.textContent = currentArtifacts[activeArtifact].content;
    }

    function applyProfile(name) {
      activeProfile = name;
      const d = PROFILE_DEFAULTS[name];
      polProject.value = d.project;
      polClient.value = d.client;
      polCurrency.value = d.currency;
      polSession.value = String(d.sessionCap);
      polDaily.value = String(d.dailyCap);
      polMonthly.value = String(d.monthlyCap);
      polServerTokens.value = String(d.maxServerTokens);
      polLoopLimit.value = String(d.loopLimit);
      polTripDlp.checked = d.tripDlp;
      polDlpCards.checked = d.dlpCards;
      polDlpIbans.checked = d.dlpIbans;
      polDlpEmails.checked = d.dlpEmails;
      renderPolicy();
    }

    const profileBtns = Array.from(document.querySelectorAll("[data-profile-preset]"));
    profileBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        profileBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
        applyProfile(btn.getAttribute("data-profile-preset"));
      });
    });

    const artifactBtns = Array.from(document.querySelectorAll("[data-artifact]"));
    artifactBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        activeArtifact = btn.getAttribute("data-artifact");
        artifactBtns.forEach((b) => {
          b.classList.toggle("is-active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        renderPolicy();
      });
    });

    [polProject, polClient, polCurrency, polSession, polDaily, polMonthly, polServerTokens, polLoopLimit, polTripDlp, polDlpCards, polDlpIbans, polDlpEmails].forEach((el) => {
      el.addEventListener("input", renderPolicy);
      el.addEventListener("change", renderPolicy);
    });

    document.getElementById("btn-download-artifact").addEventListener("click", () => {
      const a = currentArtifacts[activeArtifact];
      triggerDownload(a.filename, a.content);
      policyFeedback.textContent = "Downloaded " + a.filename;
    });
    document.getElementById("btn-copy-artifact").addEventListener("click", () => {
      const a = currentArtifacts[activeArtifact];
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(a.content).then(() => {
          policyFeedback.textContent = "Copied " + a.filename;
        });
      }
    });
    applyProfile("solo");

    // --- Tab 3: 1/10th SaaS Cost ROI ---
    const roiSaas = document.getElementById("roi-saas");
    const roiTier = document.getElementById("roi-tier");
    const roiWaste = document.getElementById("roi-token-waste");

    function renderRoi() {
      const wasteNum = Number(roiWaste.value);
      document.getElementById("val-token-waste").textContent = "$" + wasteNum + "/mo";
      const res = calculateSaasRoiCents(roiSaas.value, Number(roiTier.value), wasteNum);
      document.getElementById("roi-saas-12m").textContent = formatUsdCents(res.saas12mCents);
      document.getElementById("roi-saas-36m").textContent = "3-yr total: " + formatUsdCents(res.saas36mCents);
      document.getElementById("roi-bc-cost").textContent = formatUsdCents(res.bcCents);
      document.getElementById("roi-net-12m").textContent = formatUsdCents(res.netTotal12mCents);
      document.getElementById("roi-pct").textContent = res.reductionPct.toFixed(1) + "%";
      document.getElementById("roi-payback").textContent = "Pays back in ~" + res.paybackDays + " day(s)";
      document.getElementById("roi-bar-saas-lbl").textContent = formatUsdCents(res.saas12mCents);
      document.getElementById("roi-bar-bc-lbl").textContent = formatUsdCents(res.bcCents);
      document.getElementById("roi-bar-bc").value = res.barPct;
    }

    [roiSaas, roiTier, roiWaste].forEach((el) => {
      el.addEventListener("input", renderRoi);
      el.addEventListener("change", renderRoi);
    });
    renderRoi();

    // --- Tab 4: Transparent Pro Pack Previewer ---
    const proPreview = document.getElementById("pro-sample-preview");
    const proBtns = Array.from(document.querySelectorAll("[data-pro-sample]"));
    proBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.getAttribute("data-pro-sample");
        proBtns.forEach((b) => {
          b.classList.toggle("is-active", b === btn);
          b.setAttribute("aria-selected", String(b === btn));
        });
        proPreview.textContent = PRO_SAMPLES[key];
      });
    });
    proPreview.textContent = PRO_SAMPLES["solo-recipes"];
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
