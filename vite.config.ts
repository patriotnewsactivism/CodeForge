import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "path";
import { defineConfig, type Plugin } from "vite";

const root = import.meta.dirname;

/**
 * Runs the app's local backend (backend/server.js) alongside the dev server.
 * It replaces the hosted Convex deployment the app was originally built on.
 */
const PID_FILE = path.join(root, "backend/data/server.pid");

/** Stops a backend left running by a previous dev-server process. */
function stopPreviousBackend() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, "utf8").trim());
    if (pid && pid !== process.pid) process.kill(pid, "SIGTERM");
  } catch {
    // nothing to stop
  }
}

function localBackend(): Plugin {
  let child: ChildProcess | null = null;
  return {
    name: "codeforge-local-backend",
    apply: "serve",
    configureServer(server) {
      stopPreviousBackend();
      child = spawn(process.execPath, [path.join(root, "backend/server.js")], {
        stdio: "inherit",
        env: { ...process.env },
      });
      child.on("exit", (code) => {
        if (code) console.error(`[backend] exited with code ${code}`);
        child = null;
      });
      server.httpServer?.on("close", () => child?.kill());
    },
    closeBundle() {
      child?.kill();
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localBackend()],
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:4100", changeOrigin: false },
    },
  },
  cacheDir: "/tmp/vite-cache",
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          "monaco": ["@monaco-editor/react"],
          "ui": ["@radix-ui/react-dialog", "@radix-ui/react-dropdown-menu", "@radix-ui/react-popover", "@radix-ui/react-select", "@radix-ui/react-switch", "@radix-ui/react-tabs", "@radix-ui/react-tooltip"],
          "convex": ["convex/react", "convex/browser"],
          "charts": ["recharts"],
          "motion": ["framer-motion"],
        },
      },
    },
  },
});
