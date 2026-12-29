# Contributing to BurnClamp

1. Keep `public-core` **100% zero external runtime dependencies** (`"dependencies": {}`, Node.js `>= 24.0.0`).
2. Keep all monetary arithmetic strictly in **`BigInt` micro-USD** (`1 USD = 1_000_000n`) — never use IEEE-754 floats for spend or ROI calculations.
3. Preserve **Strict CSP (`connect-src 'none'`)**, zero `innerHTML`/`eval`, zero inline `style=`/`on*` attributes, and zero external CDNs across `docs/`.
4. Run the full verification suite before opening a PR:

```bash
npm test
python tests/playwright-subpath-audit.py
```
