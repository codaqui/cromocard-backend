# syntax=docker/dockerfile:1
#
# Um Dockerfile, duas imagens (os nomes batem com infra/docker-compose.yml):
#   docker build --target api -t ghcr.io/codaqui/cromocard-api:<sha> .
#   docker build --target ws  -t ghcr.io/codaqui/cromocard-ws:<sha>  .
# A imagem api também roda o serviço "migrate" do compose ("prisma migrate deploy"),
# por isso a CLI do Prisma, o prisma.config.ts e a pasta database/ ficam na imagem final.

# ---- Estágio 1: dependências completas + build (tsup) ----
FROM node:24-alpine AS build
WORKDIR /app
# O schema e o prisma.config.ts entram antes do npm ci: o postinstall roda "prisma generate"
COPY package.json package-lock.json prisma.config.ts ./
COPY database ./database
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- Estágio 2: só as dependências de produção ----
FROM node:24-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY database ./database
# Sem --ignore-scripts: o postinstall do Prisma baixa o schema engine usado pelo migrate,
# que roda na rede "data", sem internet
RUN npm ci --omit=dev && npm cache clean --force

# ---- Estágio 3: base comum das imagens finais ----
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PATH=/app/node_modules/.bin:$PATH
# npm/yarn/corepack não são usados em runtime, e o npm embutido traz dependências
# com CVEs que o Trivy reprova. Removê-los também diminui a superfície de ataque.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
       /usr/local/lib/node_modules/corepack /usr/local/bin/corepack \
       /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Atualiza os pacotes do Alpine que já têm correção de segurança e que a imagem oficial do Node
# ainda não trouxe (ex.: o openssl, libcrypto3 e libssl3), para o Trivy não reprovar a imagem.
# O APK_UPGRADE_RUN (o id da execução, passado pelo CI) refaz esta camada a cada build: sem ele, o
# cache do GitHub Actions reaproveita um apk upgrade antigo e a correção nova não entra na imagem.
ARG APK_UPGRADE_RUN=local
RUN echo "apk upgrade ${APK_UPGRADE_RUN}" && apk upgrade --no-cache
COPY --from=prod-deps --chown=node:node /app/package.json /app/prisma.config.ts ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/database ./database
# O client do Prisma (src/generated) vai embutido no dist pelo tsup
COPY --from=build --chown=node:node /app/dist ./dist
# Pasta do storage local (ADR-009) com dono node: o /app é do root e a API roda como node.
# O volume nomeado do Compose herda esse dono na primeira montagem.
RUN mkdir -p /app/uploads && chown node:node /app/uploads
# Usuário não-root que já vem na imagem oficial do Node (uid 1000)
USER node

# ---- Imagem cromocard-ws ----
FROM runtime AS ws
ENV PORT=3001
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/ws-server.js"]

# ---- Imagem cromocard-api (último estágio = padrão do "docker build" sem --target) ----
FROM runtime AS api
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
