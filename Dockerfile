# CodeForge backend — the app's own local backend (backend/server.js) as a
# Docker image, so it runs on Hermes (Contabo) instead of a laptop.
#
# The server is plain Node (no framework): auth, projects, files, AI chat,
# live updates over SSE, all in a JSON file store. It cannot run on Vercel
# serverless functions (long-lived SSE + a file store), so it lives here.
#
# Build:  docker build -t codeforge-backend .
# Run:    docker run -d --name codeforge-backend --restart unless-stopped \
#           -p 172.18.0.1:4100:4100 \
#           -v codeforge-data:/data \
#           --env-file /home/hermes/codeforge-backend.env \
#           codeforge-backend
# The publish binds the Docker bridge gateway only, so the API is reachable
# from Caddy (reverse_proxy 172.18.0.1:4100) but not from the public internet.
# Caddy serves it at https://codeforge-api.donmatthews.live and Vercel
# rewrites /api/* to that origin (see vercel.json).
FROM node:22-alpine
WORKDIR /app

# esbuild is the backend's only npm dependency: backend/runtime/load.js
# bundles backend/functions/*.ts at startup. Install it alone; the
# frontend's node_modules are not needed in this image.
RUN npm install --no-save esbuild@0.27.0

COPY backend ./backend

ENV NODE_ENV=production \
    BACKEND_PORT=4100 \
    BACKEND_HOST=0.0.0.0 \
    BACKEND_DATA_FILE=/data/db.json \
    BACKEND_WATCH=0

VOLUME ["/data"]
EXPOSE 4100
CMD ["node", "backend/server.js"]
