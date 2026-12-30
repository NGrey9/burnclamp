import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = resolve(fileURLToPath(import.meta.url), "..");
const ROOT = resolve(__dirname, "..");
const DOCS = join(ROOT, "docs");
const HTML_FILES = ["index.html", "privacy.html", "terms.html", "refund.html"];
const EXPECTED_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'self'; object-src 'none';";

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === ".git" || name === "node_modules") continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

describe("BurnClamp Docs Strict-CSP, Zero-XSS, Zero-Leak & Browser Engine Parity", () => {
  it("enforces Strict CSP (connect-src 'none'), 0 innerHTML/eval/inline handlers/styles, 0 CDNs, and valid ./ links", () => {
    assert.equal(existsSync(join(DOCS, ".nojekyll")), true);
    assert.equal(statSync(join(DOCS, ".nojekyll")).size, 0);

    const forbidden = ["inner" + "HTML", "outer" + "HTML", "insertAdjacent" + "HTML", "document." + "write", "unsafe-" + "inline", "unsafe-" + "eval"];
    const cdnRe = /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com/i;

    for (const file of HTML_FILES) {
      const html = readFileSync(join(DOCS, file), "utf8");
      assert.match(html, /^<!DOCTYPE html>/i, `${file}: missing DOCTYPE`);
      assert.ok(html.includes(`content="${EXPECTED_CSP}"`), `${file}: missing exact Strict CSP`);
      assert.equal(/\son[a-z]+\s*=/i.test(html), false, `${file}: inline event handler forbidden`);
      assert.equal(/\sstyle\s*=/i.test(html), false, `${file}: inline style forbidden`);
      assert.equal(cdnRe.test(html), false, `${file}: external CDN forbidden`);
      assert.equal(/https?:\/\/polar\.sh\/ngrey9-studio(?![/a-z])/i.test(html), false, `${file}: dead bare polar.sh/ngrey9-studio URL forbidden`);
      for (const sink of forbidden) {
        assert.equal(html.includes(sink), false, `${file}: forbidden token ${sink}`);
      }
      for (const m of html.matchAll(/\b(?:href|src)="(\.[^"#]+)/g)) {
        const target = join(DOCS, m[1].slice(2));
        assert.equal(existsSync(target), true, `${file}: broken local link ${m[1]}`);
      }
      assert.equal(/(?:href|src)="\/(?!\/)/.test(html), false, `${file}: root-absolute / breaks /burnclamp/ subpath`);
    }

    const appJs = readFileSync(join(DOCS, "app.js"), "utf8");
    for (const sink of forbidden) {
      assert.equal(appJs.includes(sink), false, `docs/app.js: forbidden token ${sink}`);
    }
    assert.equal(/\.style\./.test(appJs), false, "docs/app.js must not mutate .style.*");
    assert.equal(/\beval\s*\(|\bnew\s+Function\s*\(/.test(appJs), false, "docs/app.js must not use eval/Function");
  });

  it("guarantees zero pro-packs/ directories, zero .zip leaks, and zero GH013 secrets inside public-core/", () => {
    assert.equal(existsSync(join(ROOT, "pro-packs")), false);
    assert.equal(existsSync(join(ROOT, "pro-pack")), false);

    const gh013 = [
      /gh[pousr]_[A-Za-z0-9]{20,}/,
      /github_pat_[A-Za-z0-9_]{20,}/,
      /AKIA[0-9A-Z]{16}/,
      /sk_(?:live|test)_[A-Za-z0-9]{16,}/,
      /sk-ant-[A-Za-z0-9_-]{20,}/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    ];
    for (const fp of walk(ROOT)) {
      assert.equal(fp.endsWith(".zip"), false, `Unexpected .zip inside public-core/: ${fp}`);
      if (/\.(ts|js|mjs|json|html|css|md|yml|jsonl)$/.test(fp)) {
        const txt = readFileSync(fp, "utf8");
        for (const re of gh013) {
          assert.equal(re.test(txt), false, `GH013 literal matched in ${fp}: ${re}`);
        }
      }
    }
  });

  it("verifies exact 4 live Polar.sh checkout URLs (3 tiers + $49 bundle), safe target/rel attributes, 0 pending-mint leftovers, and Pro ZIP SHA-256 digests", () => {
    const expectedPolar = new Set([
      "https://buy.polar.sh/polar_cl_pU3ngu6wN1TKhyR8FjNNkXLnlZWBPOpqKQ74B48V3yM",
      "https://buy.polar.sh/polar_cl_Q3N77m9KDWeIUmbHWWhPd9IZoivWlhNEWR94H0sZx3h",
      "https://buy.polar.sh/polar_cl_ip6Q4liImTa6AukpEtmfyLCRT2JBkiQ6raHj50oRIyj",
      "https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC",
    ]);
    const expectedShas = [
      "019aabb93bcd0c9c4475087d33cc0956810655b04f46c5b1d506a2c3575e9635",
      "21341862f65e93de7454ab6958737668e47ad58d650e611137b4c6ec1af89616",
      "6f50387b9f2f717519029f09fbb010260a13facf453e047cc74479f5cf14bc5d",
    ];

    const indexHtml = readFileSync(join(DOCS, "index.html"), "utf8");
    const readmeMd = readFileSync(join(ROOT, "README.md"), "utf8");

    assert.equal(/pending-mint|pending\s+mint/i.test(indexHtml), false, "docs/index.html still has pending-mint placeholder");
    assert.equal(/pending-mint|pending\s+mint/i.test(readmeMd), false, "README.md still has pending-mint placeholder");

    const indexPolar = [...indexHtml.matchAll(/https:\/\/buy\.polar\.sh\/[A-Za-z0-9_-]+/g)].map((m) => m[0]);
    assert.ok(indexPolar.length >= 4, `Expected >= 4 live Polar.sh link occurrences in docs/index.html, got ${indexPolar.length}`);
    assert.deepEqual(new Set(indexPolar), expectedPolar, "docs/index.html Polar.sh checkout URLs mismatch");

    for (const url of expectedPolar) {
      assert.ok(readmeMd.includes(url), `README.md missing live Polar.sh URL ${url}`);
      const allAnchors = [...indexHtml.matchAll(new RegExp(`<a\\b[^>]*href="${url}"[^>]*>`, "g"))].map((m) => m[0]);
      assert.ok(allAnchors.length >= 1, `docs/index.html missing anchor for ${url}`);
      for (const tag of allAnchors) {
        assert.match(tag, /target="_blank"/, `Anchor for ${url} missing target="_blank"`);
        assert.match(tag, /rel="noopener noreferrer"/, `Anchor for ${url} missing rel="noopener noreferrer"`);
      }
    }

    for (const sha of expectedShas) {
      assert.ok(readmeMd.includes(sha), `README.md missing Pro ZIP SHA-256 ${sha}`);
      assert.ok(indexHtml.includes(sha), `docs/index.html missing Pro ZIP SHA-256 ${sha}`);
    }
  });

  it("verifies browser engine BigInt ROI, MCP Bloat X-Ray, and 4-profile artifact generator in node:vm", () => {
    const appJs = readFileSync(join(DOCS, "app.js"), "utf8");
    const sandbox = { globalThis: {} };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(appJs, sandbox, { filename: "docs/app.js" });
    const eng = sandbox.__burnclampStudioEngine;
    assert.ok(eng);

    const xray = eng.auditMcpBrowser(eng.XRAY_PRESETS.bloated, "claude-sonnet-4-5", 6000);
    assert.ok(xray.totalTokens > 80_000);
    assert.ok(xray.savingsPct >= 80);
    assert.ok(xray.savingsMicroUsd > 0n);

    const roi = eng.calculateSaasRoiCents("vantage-business", 19, 85);
    assert.equal(roi.saas12mCents, 240_000n);
    assert.equal(roi.bcCents, 1_900n);
    assert.equal(roi.netTotal12mCents, 340_100n);
    assert.equal(eng.formatUsdCents(roi.netTotal12mCents), "$3,401.00");

    for (const prof of ["solo", "agency", "compliance", "ci-fleet"]) {
      const arts = eng.buildArtifacts(prof, eng.PROFILE_DEFAULTS[prof]);
      assert.equal(JSON.parse(arts.policy.content).profile, prof);
      assert.ok(arts.docker.content.includes("network_mode: none"));
      assert.ok(arts.gha.content.includes("actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683"));
    }
  });

  it("validates Official MCP Registry server.json (2025-12-11), glama.json, Glama-ready Dockerfile/.dockerignore & SHA-pinned ghcr.yml", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

    // 1. Official MCP Registry server.json (schema 2025-12-11 + oci.go rules)
    const serverPath = join(ROOT, "server.json");
    assert.equal(existsSync(serverPath), true, "Missing root server.json");
    const serverJson = JSON.parse(readFileSync(serverPath, "utf8"));
    assert.equal(serverJson.$schema, "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    assert.equal(serverJson.name, "io.github.NGrey9/burnclamp");
    assert.match(serverJson.name, /^[a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9]\/[a-zA-Z0-9][a-zA-Z0-9._-]*[a-zA-Z0-9]$/);
    assert.equal(typeof serverJson.title, "string");
    assert.ok(serverJson.title.length >= 1 && serverJson.title.length <= 100);
    assert.equal(typeof serverJson.description, "string");
    assert.ok(
      serverJson.description.length >= 1 && serverJson.description.length <= 100,
      `server.json description must be 1..100 chars (got ${serverJson.description.length})`,
    );
    assert.equal(serverJson.version, pkg.version);
    assert.match(serverJson.version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    assert.notEqual(serverJson.version, "latest");
    assert.equal(serverJson.websiteUrl, "https://ngrey9.github.io/burnclamp/");
    assert.deepEqual(serverJson.repository, {
      url: "https://github.com/NGrey9/burnclamp",
      source: "github",
      id: "1516353406",
    });

    assert.ok(Array.isArray(serverJson.packages) && serverJson.packages.length === 1);
    const ociPkg = serverJson.packages[0];
    assert.equal(ociPkg.registryType, "oci");
    assert.equal(ociPkg.identifier, `ghcr.io/ngrey9/burnclamp:v${pkg.version}`);
    assert.equal(ociPkg.runtimeHint, "docker");
    assert.deepEqual(ociPkg.transport, { type: "stdio" });
    // Hard Official MCP Registry oci.go rejections:
    assert.equal("registryBaseUrl" in ociPkg, false, "OCI package must NOT specify registryBaseUrl");
    assert.equal("version" in ociPkg, false, "OCI package must NOT specify version (embedded in identifier tag)");
    assert.equal("fileSha256" in ociPkg, false, "OCI package must NOT specify fileSha256");

    // 2. Glama ownership manifest (glama.json)
    const glamaPath = join(ROOT, "glama.json");
    assert.equal(existsSync(glamaPath), true, "Missing root glama.json");
    const glamaJson = JSON.parse(readFileSync(glamaPath, "utf8"));
    assert.equal(glamaJson.$schema, "https://glama.ai/mcp/schemas/server.json");
    assert.deepEqual(glamaJson.maintainers, ["NGrey9"]);

    // 3. Glama-introspection-ready Dockerfile & .dockerignore
    const dockerfile = readFileSync(join(ROOT, "Dockerfile"), "utf8");
    assert.match(dockerfile, /^FROM node:24-alpine\b/m, "Dockerfile must use clean Node 24 Alpine base image");
    assert.ok(
      dockerfile.includes('io.modelcontextprotocol.server.name="io.github.NGrey9/burnclamp"'),
      "Dockerfile missing required Official MCP Registry OCI ownership LABEL",
    );
    assert.match(dockerfile, /^USER burnclamp\b/m, "Dockerfile must run as non-root user burnclamp");
    assert.match(
      dockerfile,
      /^CMD \["node", "src\/mcp-server\.ts"\]\s*$/m,
      'Dockerfile must start native MCP stdio server via CMD ["node", "src/mcp-server.ts"]',
    );
    assert.equal(
      /^ENTRYPOINT\s+\["node",\s*"src\/cli\.ts"\]/m.test(dockerfile),
      false,
      "Dockerfile must not lock ENTRYPOINT to src/cli.ts (breaks Glama MCP stdio introspection)",
    );

    const dockerignorePath = join(ROOT, ".dockerignore");
    assert.equal(existsSync(dockerignorePath), true, "Missing root .dockerignore");
    const dockerignore = readFileSync(dockerignorePath, "utf8");
    for (const entry of [".git", ".github", "docs", "tests", "pro-packs", "*.zip", ".env"]) {
      assert.ok(
        dockerignore.split(/\r?\n/).some((line) => line.trim() === entry),
        `.dockerignore missing required exclusion "${entry}"`,
      );
    }

    // 4. SHA-pinned GHCR publishing workflow (.github/workflows/ghcr.yml)
    const ghcrPath = join(ROOT, ".github", "workflows", "ghcr.yml");
    assert.equal(existsSync(ghcrPath), true, "Missing .github/workflows/ghcr.yml");
    const ghcrYml = readFileSync(ghcrPath, "utf8");
    assert.equal(ghcrYml.includes("\t"), false, "ghcr.yml must not contain tab characters");
    assert.match(ghcrYml, /tags:\s*\r?\n\s*-\s*"v\*"/);
    assert.match(ghcrYml, /\bworkflow_dispatch:/);
    assert.match(ghcrYml, /\bpackages:\s*write\b/);
    assert.ok(ghcrYml.includes("ghcr.io"));
    assert.ok(ghcrYml.includes("ngrey9/burnclamp"));
    assert.ok(ghcrYml.includes("io.github.NGrey9/burnclamp"));
    const usesMatches = [...ghcrYml.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
    assert.ok(usesMatches.length >= 6, `Expected >= 6 pinned actions in ghcr.yml, found ${usesMatches.length}`);
    for (const ref of usesMatches) {
      assert.match(ref, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, `Unpinned action in ghcr.yml: ${ref}`);
    }

    // 5. SHA-pinned Official MCP Registry GitHub OIDC publishing workflow (.github/workflows/mcp-registry-publish.yml)
    const regWfPath = join(ROOT, ".github", "workflows", "mcp-registry-publish.yml");
    assert.equal(existsSync(regWfPath), true, "Missing .github/workflows/mcp-registry-publish.yml");
    const regWfYml = readFileSync(regWfPath, "utf8");
    assert.equal(regWfYml.includes("\t"), false, "mcp-registry-publish.yml must not contain tab characters");
    assert.match(regWfYml, /\bworkflow_dispatch:/);
    assert.match(regWfYml, /\bid-token:\s*write\b/);
    assert.match(regWfYml, /\bMCP_PUBLISHER_VERSION:\s*v\d+\.\d+\.\d+\b/);
    assert.match(regWfYml, /\bMCP_PUBLISHER_LINUX_AMD64_SHA256:\s*[0-9a-f]{64}\b/);
    assert.ok(regWfYml.includes("sha256sum -c -"), "mcp-registry-publish.yml must verify archive SHA-256");
    assert.ok(regWfYml.includes("cosign verify-blob"), "mcp-registry-publish.yml must verify Sigstore Cosign bundle");
    assert.ok(regWfYml.includes("./mcp-publisher validate"), "mcp-registry-publish.yml must run mcp-publisher validate");
    assert.ok(regWfYml.includes("./mcp-publisher login github-oidc"), "mcp-registry-publish.yml must login via github-oidc");
    assert.ok(regWfYml.includes("./mcp-publisher publish"), "mcp-registry-publish.yml must run mcp-publisher publish");
    const regUses = [...regWfYml.matchAll(/^\s*uses:\s*([^\s#]+)/gm)].map((m) => m[1]);
    assert.ok(regUses.length >= 3, `Expected >= 3 pinned actions in mcp-registry-publish.yml, found ${regUses.length}`);
    for (const ref of regUses) {
      assert.match(ref, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/, `Unpinned action in mcp-registry-publish.yml: ${ref}`);
    }
  });

  it("validates 1200x630 docs/og-card.png, OG/Twitter meta tags, llms.txt, robots.txt, sitemap.xml, and 4-Pillar footer strip", () => {
    const pngBuf = readFileSync(join(DOCS, "og-card.png"));
    assert.equal(pngBuf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "docs/og-card.png missing PNG signature");
    assert.equal(pngBuf.readUInt32BE(16), 1200, "docs/og-card.png width must be 1200");
    assert.equal(pngBuf.readUInt32BE(20), 630, "docs/og-card.png height must be 630");

    const indexHtml = readFileSync(join(DOCS, "index.html"), "utf8");
    for (const meta of [
      '<meta property="og:title"',
      '<meta property="og:description"',
      '<meta property="og:image" content="https://ngrey9.github.io/burnclamp/og-card.png">',
      '<meta property="og:url" content="https://ngrey9.github.io/burnclamp/">',
      '<meta property="og:type" content="website">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:image" content="https://ngrey9.github.io/burnclamp/og-card.png">',
      "VeriStack 4-Pillar Local Guardrail Suite",
      "https://ngrey9.github.io/pinfence/",
      "https://ngrey9.github.io/hookguard/",
      "https://ngrey9.github.io/rowfence/",
      "https://ngrey9.github.io/veristack-studio/",
    ]) {
      assert.ok(indexHtml.includes(meta), `docs/index.html missing ${meta}`);
    }

    const readmeMd = readFileSync(join(ROOT, "README.md"), "utf8");
    for (const tok of [
      "VeriStack 4-Pillar Local Guardrail Suite",
      "https://ngrey9.github.io/pinfence/",
      "https://ngrey9.github.io/hookguard/",
      "https://ngrey9.github.io/rowfence/",
      "https://ngrey9.github.io/veristack-studio/",
    ]) {
      assert.ok(readmeMd.includes(tok), `README.md missing ${tok}`);
    }

    const robots = readFileSync(join(DOCS, "robots.txt"), "utf8");
    assert.match(robots, /Allow:\s*\//);
    assert.ok(robots.includes("Sitemap: https://ngrey9.github.io/burnclamp/sitemap.xml"));

    const sitemap = readFileSync(join(DOCS, "sitemap.xml"), "utf8");
    for (const loc of [
      "https://ngrey9.github.io/burnclamp/",
      "https://ngrey9.github.io/burnclamp/llms.txt",
      "https://ngrey9.github.io/burnclamp/privacy.html",
      "https://ngrey9.github.io/burnclamp/terms.html",
      "https://ngrey9.github.io/burnclamp/refund.html",
    ]) {
      assert.ok(sitemap.includes(`<loc>${loc}</loc>`), `sitemap.xml missing ${loc}`);
    }

    const llms = readFileSync(join(DOCS, "llms.txt"), "utf8");
    for (const tok of [
      "io.github.NGrey9/burnclamp",
      "ghcr.io/ngrey9/burnclamp:v1.0.0",
      "https://github.com/NGrey9/burnclamp",
      "https://ngrey9.github.io/burnclamp/",
      "https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC",
    ]) {
      assert.ok(llms.includes(tok), `llms.txt missing ${tok}`);
    }
  });
});
