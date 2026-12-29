FROM node:24-alpine

WORKDIR /app
COPY package.json tsconfig.json ./
COPY src ./src
COPY profiles ./profiles
COPY fixtures ./fixtures

RUN addgroup -S burnclamp && adduser -S burnclamp -G burnclamp \
  && chown -R burnclamp:burnclamp /app

USER burnclamp
ENV NODE_ENV=production

ENTRYPOINT ["node", "src/cli.ts"]
CMD ["--help"]
