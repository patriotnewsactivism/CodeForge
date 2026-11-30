/**
 * Local shell for the IDE terminal.
 *
 * The terminal was written against E2B cloud sandboxes. With no E2B key — the
 * normal state of this sandbox — commands run here instead: the project's files
 * are materialized into a per-project workspace under /tmp and the command runs
 * there, so you can run the generated tests, inspect files and reproduce a bug
 * live.
 */
import { exec } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join("/tmp", "codeforge-sandbox");
const MAX_OUTPUT = 200 * 1024;

function workspaceFor(projectId) {
  const safe = String(projectId || "project").replace(/[^\w.-]/g, "_");
  return path.join(ROOT, safe);
}

function resolveInside(dir, relative) {
  const target = path.resolve(dir, relative);
  if (target !== dir && !target.startsWith(dir + path.sep)) {
    throw new Error(`Refusing to write outside the workspace: ${relative}`);
  }
  return target;
}

/** Writes the project's files into the workspace (creating parents as needed). */
export function syncWorkspace(projectId, files) {
  const dir = workspaceFor(projectId);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of files || []) {
    if (file?.type !== "file" || typeof file.content !== "string") continue;
    const target = resolveInside(dir, file.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
  return dir;
}

export function runLocalShell({
  projectId,
  files,
  command,
  timeoutMs = 20000,
}) {
  const dir = syncWorkspace(projectId, files);
  return new Promise(resolve => {
    exec(
      command,
      {
        cwd: dir,
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT,
        env: { ...process.env, HOME: dir, PWD: dir },
      },
      (error, stdout, stderr) => {
        const exitCode = error
          ? typeof error.code === "number"
            ? error.code
            : 1
          : 0;
        resolve({
          stdout: stdout || "",
          stderr: stderr || "",
          exitCode,
          timedOut: Boolean(error?.killed),
          cwd: dir,
        });
      },
    );
  });
}

export const workspacePath = workspaceFor;
