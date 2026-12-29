FROM node:24-alpine

LABEL io.modelcontextprotocol.server.name="io.github.ngrey9/burnclamp" \
      org.opencontainers.image.title="BurnClamp MCP Server" \
      org.opencontainers.image.description="Local AI agent & MCP FinOps circuit-breaker, context-bloat X-Ray, BigInt ledger & DLP redactor." \
      org.opencontainers.image.url="https://ngrey9.github.io/burnclamp/" \
      org.opencontainers.image.source="https://github.com/NGrey9/burnclamp" \
      org.opencontainers.image.licenses="MIT"

WORKDIR /app
COPY package.json tsconfig.json server.json ./
COPY src ./src
COPY profiles ./profiles
COPY fixtures ./fixtures

RUN addgroup -S burnclamp && adduser -S burnclamp -G burnclamp \
  && chown -R burnclamp:burnclamp /app

USER burnclamp
ENV NODE_ENV=production

CMD ["node", "src/mcp-server.ts"]
