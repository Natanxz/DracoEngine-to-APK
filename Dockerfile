# The converter website (page + API) as one small container. Railway builds this file automatically;
# it also runs anywhere Docker does:
#
#   docker build -t draco-converter .
#   docker run -p 3000:3000 -e GITHUB_TOKEN=... -e GITHUB_REPO=owner/name draco-converter
#
# There is nothing to install: the server uses only what Node already ships with.
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
COPY server ./server
COPY tools/prepare-game.mjs ./tools/prepare-game.mjs
COPY docs ./docs

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
