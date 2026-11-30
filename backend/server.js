/**
 * CodeForge local backend.
 *
 * Replaces the hosted Convex deployment with a small HTTP + SSE server:
 *   POST /api/query|mutation|action  { path: "module.function", args }
 *   POST /api/auth/signUp|signIn|signOut
 *   GET  /api/auth/me
 *   GET  /api/events                 server-sent change notifications
 *   ANY  /http/*                     HTTP actions defined in backend/functions/http.ts
 *
 * The app's own function modules run unchanged on top of backend/runtime.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

import { Store } from "./runtime/store.js";
import { createContext, invokeFunction } from "./runtime/context.js";
import { buildRegistry } from "./runtime/load.js";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.join(HERE, "..");
const FUNCTIONS_DIR = path.join(HERE, "functions");
const BUILD_DIR = path.join(HERE, ".build");
const DATA_FILE = process.env.BACKEND_DATA_FILE || path.join(HERE, "data", "db.json");
const PORT = Number(process.env.BACKEND_PORT || 4100);

// ─── Environment ────────────────────────────────────────────────
function loadEnvFile(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    // optional
  }
}
loadEnvFile("/run/base44/app.env");
loadEnvFile(path.join(ROOT, ".env.local"));
loadEnvFile(path.join(ROOT, ".env"));

// ─── State ──────────────────────────────────────────────────────
const store = new Store(DATA_FILE);
let registry = {};
let httpRoutes = [];
let loadError = null;

async function reloadFunctions() {
  try {
    const built = await buildRegistry({ functionsDir: FUNCTIONS_DIR, outDir: BUILD_DIR });
    registry = built.registry;
    httpRoutes = built.httpRoutes;
    loadError = null;
    console.log(`[backend] loaded ${Object.keys(registry).length} modules`);
  } catch (error) {
    loadError = error.message || String(error);
    console.error("[backend] failed to load functions:\n" + loadError);
  }
}

// ─── Sessions ───────────────────────────────────────────────────
const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => ({
  salt,
  hash: crypto.scryptSync(password, salt, 64).toString("hex"),
});
const verifyPassword = (password, salt, expected) => {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function identityForToken(token) {
  const session = token ? store.data.sessions[token] : null;
  if (!session) return null;
  const user = store.get(session.userId);
  if (!user) return null;
  return {
    subject: user._id,
    sessionId: token,
    email: user.email,
    name: user.name,
    tokenIdentifier: `local|${user._id}`,
    issuer: "local",
  };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  store.data.sessions[token] = { userId, createdAt: Date.now() };
  store.scheduleSave();
  return token;
}

// ─── HTTP helpers ───────────────────────────────────────────────
const json = (res, status, payload) => {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(body);
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const tokenFrom = (req) => {
  const header = req.headers.authorization || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return req.headers["x-auth-token"] || null;
};

// ─── SSE ────────────────────────────────────────────────────────
const sseClients = new Set();
let broadcastTimer = null;
function broadcastChange() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const payload = `event: change\ndata: ${JSON.stringify({ version: store.data.version })}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }, 40);
}
store.onChange(broadcastChange);

// ─── Auth endpoints ─────────────────────────────────────────────
async function handleAuth(req, res, action) {
  const raw = await readBody(req);
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json(res, 400, { error: "Invalid JSON body" });
  }

  if (action === "me") {
    const identity = identityForToken(tokenFrom(req));
    return json(res, 200, { user: identity ? store.get(identity.subject) : null });
  }

  if (action === "signOut") {
    const token = tokenFrom(req);
    if (token) {
      delete store.data.sessions[token];
      store.scheduleSave();
    }
    return json(res, 200, { ok: true });
  }

  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email) return json(res, 400, { error: "Email is required" });

  if (action === "signUp") {
    if (password.length < 8) {
      return json(res, 400, { error: "Password must be at least 8 characters" });
    }
    const existing = store.all("users").find((u) => (u.email || "").toLowerCase() === email);
    if (existing) return json(res, 400, { error: "An account with this email already exists" });
    const userId = store.insert("users", {
      email,
      name: body.name || email.split("@")[0],
      emailVerificationTime: Date.now(),
    });
    const { salt, hash } = hashPassword(password);
    store.insert("authAccounts", {
      userId,
      provider: "password",
      providerAccountId: email,
      salt,
      secret: hash,
    });
    const token = createSession(userId);
    return json(res, 200, { token, user: store.get(userId) });
  }

  if (action === "signIn") {
    const account = store
      .all("authAccounts")
      .find((a) => a.provider === "password" && a.providerAccountId === email);
    if (!account || !verifyPassword(password, account.salt, account.secret)) {
      return json(res, 400, { error: "Invalid email or password" });
    }
    const token = createSession(account.userId);
    return json(res, 200, { token, user: store.get(account.userId) });
  }

  return json(res, 404, { error: "Unknown auth action" });
}

// ─── Function endpoints ────────────────────────────────────────
async function handleFunction(req, res, kind) {
  const raw = await readBody(req);
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json(res, 400, { error: "Invalid JSON body" });
  }

  const identity = identityForToken(tokenFrom(req));
  const ref = String(body.path || "");
  if (!ref.includes(".")) return json(res, 400, { error: `Invalid function path "${ref}"` });
  if (loadError) return json(res, 500, { error: `Backend failed to load: ${loadError}` });

  const started = Date.now();
  try {
    const result = await invokeFunction({ store, registry, ref, args: body.args ?? {}, identity });
    if (kind !== "query") broadcastChange();
    return json(res, 200, { result });
  } catch (error) {
    const message = error?.message || String(error);
    if (kind !== "query") console.error(`[backend] ${ref} failed:`, message);
    return json(res, 400, { error: message });
  } finally {
    if (kind === "action" && Date.now() - started > 2000) {
      console.log(`[backend] ${ref} took ${Date.now() - started}ms`);
    }
  }
}

// ─── HTTP actions (backend/functions/http.ts) ──────────────────
async function handleHttpAction(req, res, pathname) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const route = httpRoutes.find((candidate) => {
    const method = candidate.method || "GET";
    if (method !== req.method) return false;
    if (candidate.path) return candidate.path === pathname;
    if (candidate.pathPrefix) return pathname.startsWith(candidate.pathPrefix);
    return false;
  });
  if (!route) return json(res, 404, { error: "Not found" });

  const identity = identityForToken(tokenFrom(req));
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req);
  try {
    const request = new Request(url, { method: req.method, headers: req.headers, body });
    const response = await route.handler(
      createContext({ store, registry, identity }),
      request,
    );
    const headers = Object.fromEntries(response.headers.entries());
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    json(res, 500, { error: error?.message || String(error) });
  }
}

// ─── Server ────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  try {
    if (pathname === "/api/health") return json(res, 200, { ok: true, version: store.data.version });

    if (pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(`event: change\ndata: ${JSON.stringify({ version: store.data.version })}\n\n`);
      sseClients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(": ping\n\n");
        } catch {
          clearInterval(heartbeat);
        }
      }, 25000);
      heartbeat.unref?.();
      req.on("close", () => {
        clearInterval(heartbeat);
        sseClients.delete(res);
      });
      return;
    }

    if (pathname === "/api/query" || pathname === "/api/mutation" || pathname === "/api/action") {
      return await handleFunction(req, res, pathname.split("/").pop());
    }

    if (pathname.startsWith("/api/auth/")) {
      return await handleAuth(req, res, pathname.slice("/api/auth/".length));
    }

    if (pathname.startsWith("/http/")) {
      return await handleHttpAction(req, res, pathname.slice("/http".length));
    }

    if (pathname === "/preview" || pathname.startsWith("/preview/")) {
      return await handleHttpAction(req, res, pathname);
    }

    return json(res, 404, { error: "Not found" });
  } catch (error) {
    console.error("[backend] request failed:", error);
    if (!res.headersSent) json(res, 500, { error: error?.message || String(error) });
    else res.end();
  }
});

await reloadFunctions();

const PID_FILE = path.join(HERE, "data", "server.pid");

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`[backend] port ${PORT} is already in use — reusing the running backend`);
    process.exit(0);
  }
  throw error;
});

// BACKEND_HOST lets the Docker deployment bind 0.0.0.0; local dev keeps 127.0.0.1.
const HOST = process.env.BACKEND_HOST || "127.0.0.1";
server.listen(PORT, HOST, () => {
  try {
    fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });
    fs.writeFileSync(PID_FILE, String(process.pid));
  } catch {
    // pid file is only used to stop a stale process on restart
  }
  console.log(`[backend] listening on http://${HOST}:${PORT}`);
});

// Rebuild the function registry when backend modules change (dev loop).
if (process.env.BACKEND_WATCH !== "0") {
  let timer = null;
  fs.watch(FUNCTIONS_DIR, { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      reloadFunctions();
    }, 250);
  });
}

const shutdown = () => {
  try {
    fs.unlinkSync(PID_FILE);
  } catch {
    // already gone
  }
  server.close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
