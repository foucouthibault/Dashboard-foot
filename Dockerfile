# syntax=docker/dockerfile:1

# Image du frontend, construite en deux étapes : build Vite sous Node 22, puis fichiers statiques
# servis par nginx, qui relaie /api vers le backend. Elle se lance avec le docker-compose.yml du
# dépôt Dashboard-foot-backend ; la production, elle, reste sur Netlify.

# ─── Build ───────────────────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /build

# Dépendances d'abord : cette couche reste en cache tant que le package-lock.json ne change pas.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts

# Types et tests sont vérifiés en CI, pas ici. Sans VITE_API_BASE_URL, l'application appelle /api
# (même origine) ; sans VITE_SENTRY_DSN, Sentry est désactivé.
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json tsconfig.vitest.json env.d.ts ./
COPY public/ public/
COPY src/ src/
RUN npm run build-only

# ─── Exécution ───────────────────────────────────────────────────────────────
# Variante non root de nginx, qui écoute sur 8080.
FROM nginxinc/nginx-unprivileged:1.30-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /build/dist/ /usr/share/nginx/html/

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
