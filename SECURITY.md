# Security Policy — BurnClamp

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `1.0.x` | Yes |

## Security Architecture Invariants

- **Zero External Runtime Dependencies:** `"dependencies": {}` — runs purely on Node.js `>= 24` standard modules (`node:crypto`, `node:fs`, `node:path`, `node:sqlite`).
- **Zero Telemetry & Zero Cloud Proxy:** BurnClamp never phones home, never uploads prompts/transcripts, and never proxies API keys through third-party servers.
- **Strict-CSP Static Web Studio (`docs/`):** Enforces `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'self'; object-src 'none';` with zero `innerHTML`, zero `eval`, zero inline styles/handlers, and zero external CDNs.
- **Zero-ReDoS DLP Engine:** All redaction patterns use linear-time bounded quantifiers paired with algorithmic Luhn (PAN), ISO 13616 MOD-97 (IBAN), and JWT Base64URL JSON header validation.
- **Tamper-Evident Audit Chain & CWE-1236 Safe Exports:** Every ledger write executes inside `BEGIN IMMEDIATE` on SQLite WAL, chains SHA-256 hashes from genesis, and neutralizes spreadsheet formula prefixes (`= + - @ \t \r \n`) in CSV exports.

## Reporting a Vulnerability

Email **Nguyen Thanh Nhan (`NGrey9` · VeriStack Studio)** at `nguyennhanqng123@gmail.com` with reproduction steps. We acknowledge private reports within 48 hours and publish coordinated fixes with credit.
