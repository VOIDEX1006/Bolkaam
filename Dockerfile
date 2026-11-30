# BolKaam — production image. Builds the Vite app, then serves the static files on port 3000.
# No API keys or .env needed: all voice + parsing runs in the browser.

# ---- build stage ----
FROM node:22-slim AS build
WORKDIR /app
COPY package.json ./
# Fresh install inside Linux (a Windows lockfile can miss Linux-only native binaries).
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

# ---- run stage ----
FROM node:22-slim
WORKDIR /app
RUN npm install -g serve@14 --no-audit --no-fund
COPY --from=build /app/dist ./dist
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD node -e "fetch('http://localhost:3000').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["serve", "-s", "dist", "-l", "3000"]
