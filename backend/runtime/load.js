/**
 * Loads the app's backend modules (backend/functions/*.ts) with esbuild,
 * rewriting the former Convex package imports to the local shims.
 */
import * as esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const SHIM_DIR = path.join(HERE, "..", "shims");

const SHIM_FILES = {
  "convex/values": "values.js",
  "convex/server": "server.js",
  "@convex-dev/auth/server": "auth-server.js",
  "@convex-dev/auth/providers/Password": "auth-providers.js",
  "@convex-dev/auth/providers/Email": "auth-providers.js",
  "@convex-dev/auth/providers/ConvexCredentials": "auth-providers.js",
  "@convex-dev/auth/providers/Anonymous": "auth-providers.js",
  lucia: "lucia.js",
};

function shimPlugin() {
  return {
    name: "local-shims",
    setup(build) {
      build.onResolve({ filter: /^convex\/(values|server)$/ }, (args) => ({
        path: path.join(SHIM_DIR, SHIM_FILES[args.path]),
      }));
      build.onResolve({ filter: /^@convex-dev\/auth\/(server|providers\/.+)$/ }, (args) => {
        const file = SHIM_FILES[args.path];
        if (!file) return null;
        return { path: path.join(SHIM_DIR, file) };
      });
      build.onResolve({ filter: /^lucia$/ }, () => ({
        path: path.join(SHIM_DIR, SHIM_FILES.lucia),
      }));
    },
  };
}

export async function buildRegistry({ functionsDir, outDir }) {
  const entries = fs
    .readdirSync(functionsDir)
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts"))
    .map((file) => path.join(functionsDir, file));

  fs.mkdirSync(outDir, { recursive: true });

  await esbuild.build({
    entryPoints: entries,
    outdir: outDir,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    logLevel: "silent",
    external: ["lucia"],
    plugins: [shimPlugin()],
  });

  const registry = {};
  for (const entry of entries) {
    const name = path.basename(entry, ".ts");
    const outFile = path.join(outDir, `${name}.js`);
    const mod = await import(`${pathToFileURL(outFile).href}?v=${Date.now()}`);
    registry[name] = mod;
  }

  const httpRoutes = registry.http?.default?.__httpRoutes ?? [];
  return { registry, httpRoutes };
}
