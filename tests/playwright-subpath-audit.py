"""Playwright Chromium Subpath (/burnclamp/) Responsive, Interactive 4-Tab & XSS Audit."""
import functools
import http.server
import pathlib
import socketserver
import struct
import threading
import sys
import urllib.request
from playwright.sync_api import sync_playwright

DOCS_DIR = pathlib.Path(__file__).resolve().parent.parent / "docs"
SUBPATH = "/burnclamp"


class SubpathHandler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean == SUBPATH or clean == SUBPATH + "/":
            rel = "index.html"
        elif clean.startswith(SUBPATH + "/"):
            rel = clean[len(SUBPATH) + 1:]
        else:
            return str(DOCS_DIR / "__subpath_violation_404__")
        return str((DOCS_DIR / rel).resolve())

    def log_message(self, format, *args):
        pass


def launch_browser(p):
    last_err = None
    for opts in ({"headless": True}, {"headless": True, "channel": "chrome"}, {"headless": True, "channel": "msedge"}):
        try:
            return p.chromium.launch(**opts)
        except Exception as exc:
            last_err = exc
    raise last_err


def main():
    with socketserver.TCPServer(("127.0.0.1", 0), SubpathHandler) as httpd:
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        base_url = f"http://127.0.0.1:{port}{SUBPATH}/"

        with sync_playwright() as p:
            browser = launch_browser(p)
            for label, vp in [("desktop-1440", {"width": 1440, "height": 900}), ("mobile-390", {"width": 390, "height": 844})]:
                page = browser.new_page(viewport=vp)
                console_errs = []
                page_errs = []
                failed_reqs = []
                page.on("console", lambda m: console_errs.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: page_errs.append(str(e)))
                page.on("requestfailed", lambda r: failed_reqs.append(r.url))

                page.goto(base_url, wait_until="networkidle")
                overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                assert overflow <= 0, f"{label}: horizontal overflow {overflow}px"

                # Verify OG/Twitter meta tags & 4-pillar cross-sell footer strip
                og_meta = page.evaluate(
                    """() => ({
                      ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
                      twitterCard: document.querySelector('meta[name="twitter:card"]')?.getAttribute('content') || '',
                      twitterImage: document.querySelector('meta[name="twitter:image"]')?.getAttribute('content') || '',
                      suiteLinks: Array.from(document.querySelectorAll('.suite-strip a[href]')).map((a) => ({
                        href: a.getAttribute('href'),
                        target: a.getAttribute('target') || '',
                        rel: a.getAttribute('rel') || '',
                      })),
                    })"""
                )
                assert og_meta["ogImage"] == "https://ngrey9.github.io/burnclamp/og-card.png", f"{label}: og:image mismatch {og_meta}"
                assert og_meta["twitterCard"] == "summary_large_image", f"{label}: twitter:card mismatch {og_meta}"
                assert og_meta["twitterImage"] == "https://ngrey9.github.io/burnclamp/og-card.png", f"{label}: twitter:image mismatch {og_meta}"
                suite_hrefs = {item["href"] for item in og_meta["suiteLinks"]}
                for req_href in (
                    "https://ngrey9.github.io/pinfence/",
                    "https://ngrey9.github.io/hookguard/",
                    "https://ngrey9.github.io/rowfence/",
                    "https://ngrey9.github.io/veristack-studio/",
                    "https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC",
                ):
                    assert req_href in suite_hrefs, f"{label}: 4-pillar footer missing {req_href}"
                for item in og_meta["suiteLinks"]:
                    assert item["target"] == "_blank" and "noopener" in item["rel"] and "noreferrer" in item["rel"], f"{label}: unsafe suite link {item}"

                # Verify og-card.png (HTTP 200, 1200x630) + llms.txt + robots.txt + sitemap.xml
                with urllib.request.urlopen(f"{base_url}og-card.png") as r:
                    assert r.status == 200, f"{label}: og-card.png HTTP {r.status}"
                    png_bytes = r.read()
                    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n", f"{label}: invalid PNG signature"
                    assert struct.unpack(">II", png_bytes[16:24]) == (1200, 630), f"{label}: og-card.png != 1200x630"
                for seo_file, needle in [
                    ("llms.txt", "io.github.NGrey9/burnclamp"),
                    ("robots.txt", "Sitemap: https://ngrey9.github.io/burnclamp/sitemap.xml"),
                    ("sitemap.xml", "<loc>https://ngrey9.github.io/burnclamp/llms.txt</loc>"),
                ]:
                    with urllib.request.urlopen(f"{base_url}{seo_file}") as r:
                        assert r.status == 200, f"{label}: {seo_file} HTTP {r.status}"
                        assert needle in r.read().decode("utf-8"), f"{label}: {seo_file} missing {needle}"

                # Tab 1: verify flamebars rendered & test XSS probe inside JSON server name
                tokens_txt = page.locator("#kpi-xray-tokens").inner_text()
                assert "85,300" in tokens_txt or "tok" in tokens_txt, f"{label}: unexpected tokens text {tokens_txt}"
                xss_payload = '{"mcpServers":{"<img src=x onerror=window.__xss=1>":{"command":"npx"}}}'
                page.locator("#xray-input").fill(xss_payload)
                page.locator("#btn-run-xray").click()
                xss_val = page.evaluate("window.__xss")
                assert xss_val is None, f"{label}: XSS executed! window.__xss={xss_val}"

                # Tab 2: 4-Profile Customizer
                page.locator("#tab-policy").click()
                page.locator('[data-profile-preset="compliance"]').click()
                preview = page.locator("#policy-artifact-preview").inner_text()
                assert '"profile": "compliance"' in preview and '"currency": "EUR"' in preview

                # Tab 3: BigInt ROI
                page.locator("#tab-roi").click()
                page.locator("#roi-saas").select_option("vantage-business")
                assert "$2,400.00" in page.locator("#roi-saas-12m").inner_text()

                # Tab 4: Pro Pack Previewer
                page.locator("#tab-preview").click()
                page.locator('[data-pro-sample="team-rollup"]').click()
                assert "UNIFIED_CFO_FINOPS_ROLLUP_V1" in page.locator("#pro-sample-preview").inner_text()

                # Verify exact 4 live Polar.sh checkout anchors (3 tiers + $49 bundle) & zero pending-mint placeholders
                polar_anchors = page.evaluate(
                    """() => Array.from(document.querySelectorAll('a[href^="https://buy.polar.sh/"]'))
                      .map((a) => ({
                        href: a.getAttribute('href'),
                        target: a.getAttribute('target') || '',
                        rel: a.getAttribute('rel') || '',
                      }))"""
                )
                expected_polar = {
                    "https://buy.polar.sh/polar_cl_pU3ngu6wN1TKhyR8FjNNkXLnlZWBPOpqKQ74B48V3yM",
                    "https://buy.polar.sh/polar_cl_Q3N77m9KDWeIUmbHWWhPd9IZoivWlhNEWR94H0sZx3h",
                    "https://buy.polar.sh/polar_cl_ip6Q4liImTa6AukpEtmfyLCRT2JBkiQ6raHj50oRIyj",
                    "https://buy.polar.sh/polar_cl_TrhWQPsqLPKw417NECe9P3SpXUyCEUv7LlsAE1LO8fC",
                }
                assert {a["href"] for a in polar_anchors} == expected_polar, f"{label}: Polar anchors mismatch {polar_anchors}"
                for a in polar_anchors:
                    assert a["target"] == "_blank" and "noopener" in a["rel"] and "noreferrer" in a["rel"], f"{label}: unsafe Polar link {a}"
                assert page.locator('[data-polar-status="pending-mint"]').count() == 0, f"{label}: pending-mint still in DOM"

                # Check legal pages return 200 & 0 console errors
                for legal in ["privacy.html", "terms.html", "refund.html"]:
                    resp = page.goto(f"{base_url}{legal}", wait_until="networkidle")
                    assert resp is not None and resp.status == 200, f"{label}: {legal} HTTP != 200"

                assert len(console_errs) == 0, f"{label}: console errors {console_errs}"
                assert len(page_errs) == 0, f"{label}: page errors {page_errs}"
                assert len(failed_reqs) == 0, f"{label}: failed requests {failed_reqs}"
                print(f"[PASS] {label}: 0px overflow, 4/4 interactive tabs, XSS=None, 4/4 live Polar links, 3/3 legal pages 200, 0 errors")
                page.close()
            browser.close()
        httpd.shutdown()


if __name__ == "__main__":
    main()
