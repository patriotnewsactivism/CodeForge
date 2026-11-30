# CodeForge v2 — Architecture

This document describes how the app actually runs today. For the product overview and setup, see [README.md](./README.md).

## Core principles

1. **Agents use tools, not text parsing.** The model returns structured tool calls (`create_file`, `edit_file`, `spawn_agent`, …). Each call executes immediately, its result goes back into the conversation, and the loop continues until the agent finishes.
2. **Everything the agents do is observable.** Thoughts, tool calls, and inter-agent messages are persisted and streamed to the IDE. A mission can be replayed from its audit trail.
3. **Local-first runtime.** The app boots without a cloud account. Backend modules keep their Convex-style shape and run on a small Node HTTP server with a JSON document store.
4. **Graceful degradation.** With no model key the agent loop runs on a deterministic offline model; with no E2B key the terminal runs in a local workspace; with no GitHub token the git panel stays in setup state.

## Runtime topology

```
Browser
  React 19 + Vite
  src/lib/backend/client.ts
    POST /api/query | /api/mutation | /api/action   { path, args }
    GET  /api/events                                SSE invalidation
        │
        │  Vite proxy: /api → http://127.0.0.1:4100
        ▼
Node HTTP server — backend/server.js
  ├── backend/functions/*.ts   loaded by esbuild via backend/runtime/load.js
  ├── backend/runtime/context.js   ctx object (db, auth, scheduler, run*)
  ├── backend/runtime/store.js     JSON document store + query builder
  ├── backend/shims/               convex/* and @convex-dev/auth/* shims
  ├── /http/*                      HTTP actions declared in functions/http.ts
  └── /preview/*                   public share links
        │
        ├── backend/data/db.json   documents, sessions, version counter
        ├── AI providers           OpenRouter · Kilo · DeepSeek · Grok · Azure · offline
        ├── GitHub REST API        per-user token from githubSettings
        ├── Stripe API             checkout sessions + webhook
        └── E2B API                optional cloud terminal
```

### Why a local runtime

The codebase was written for a hosted Convex deployment. Running it unchanged required a compatibility layer:

- **Loader** (`runtime/load.js`): bundles `backend/functions/*.ts` with esbuild, rewriting `convex/values`, `convex/server`, `@convex-dev/auth/server`, and the Password provider to files in `backend/shims/`. The result is a registry of `module.function` entries plus any `http.route` definitions.
- **Context** (`runtime/context.js`): implements the `ctx` surface the modules use:
  - `db.get/insert/patch/replace/delete/query`
  - `db.query(table).withIndex(name, q => q.eq(...)).filter(...).order(...).take/first/collect/unique/paginate/count`
  - `auth.getUserIdentity()`
  - `scheduler.runAfter/runAt/cancel`
  - `runQuery/runMutation/runAction` (nested calls capped at depth 12)
  - `storage.*` is a stub — file storage is not available locally
- **Store** (`runtime/store.js`): tables in a JSON file, ids of the form `table:seq`, `_creationTime`, a global `version` bumped on every write, debounced persistence (120 ms), and change listeners that drive SSE broadcasts.
- **Client** (`src/lib/backend/client.ts`): posts function references, keeps a session token in `localStorage` (`codeforge.session`), and re-runs queries when an SSE `change` event arrives. `src/lib/backend/react.ts` wraps this in `useQuery` / `useMutation` / `useAction` with `useSyncExternalStore`.

This layer is intentionally narrow: it covers the API surface this app uses, not the whole Convex feature set. Anything that depends on true ACID transactions, cross-process consistency, or file storage is out of scope.

### HTTP endpoints

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/query` `POST /api/mutation` `POST /api/action` | `{ path: "module.function", args }` → result |
| `POST /api/auth/signUp` `signIn` `signOut`, `GET /api/auth/me` | scrypt password hashing, random session token |
| `GET /api/events` | SSE stream of `{ version }` change events |
| `GET /api/health` | `{ ok: true, version }` |
| `GET /preview/:token`, `GET /preview?t=:token` | renders a shared project's static preview |
| `POST /stripe/webhook` | forwards the raw body to `subscriptions.handleStripeWebhook` |
| `ANY /http/*` | routes declared with `http.route` in `functions/http.ts` |

Module reload: `backend/server.js` watches `backend/functions/` and rebuilds the registry (disable with `BACKEND_WATCH=0`). A rebuild that fails keeps the previous registry and logs the error.

## Agent engine

`backend/functions/engine.ts`

### Mission lifecycle

```
launchMission
  ├── auth + plan check (checkUsageAllowed "mission")
  ├── insert missions row (status: planning)
  ├── create orchestrator agentRun (role: orchestrator, depth 0)
  └── runAgentLoop (scheduled)
        └── loop: build messages → callAIWithTools → execute each tool call
              ├── create_file / edit_file / delete_file / read_file
              ├── list_files / search_files
              ├── spawn_agent → new agentRun + nested runAgentLoop
              ├── send_message → agentMessages row
              └── complete_task → completeAgentRun
        └── on finish: checkMissionComplete
              └── when all agents are terminal: mission status + totals
```

Key properties:

- Every iteration writes an `agentThoughts` row (`thinking` / `acting` / `observing` / `reflecting`).
- Every tool call writes a `toolCalls` row before execution and completes it with output, status, timing, and duration.
- `loopIteration` and `maxIterations` bound runaway loops; the model is re-prompted with the accumulated tool results.
- `spawn_agent` takes a role, title, description, and optional model; the child inherits a scoped context and reports results upward.
- Cost and tokens are written to `agentRuns`, `costEntries`, and rolled up to `missions`.

### Tool registry

| Tool | Input (abridged) | Effect |
| --- | --- | --- |
| `create_file` | `path`, `content` | insert/upsert a file |
| `edit_file` | `path`, `old_content`/`new_content` or full content | replace file content |
| `delete_file` | `path` | delete the file |
| `read_file` | `path` | return file content |
| `list_files` | — | project file listing |
| `search_files` | `query` | search file contents |
| `spawn_agent` | `role`, `title`, `description`, `model?` | create a child agent run |
| `send_message` | `toAgentId?`, `type`, `content` | inter-agent message |
| `complete_task` | `summary` | finish the agent run |

Not present: `run_command`, package install, build, test execution. Agents therefore cannot compile or verify what they write. Adding these requires a real execution sandbox (see [Roadmap](./README.md#roadmap)).

### Models and providers

`backend/runtime/providers.js` resolves a model id to `{ endpoint, apiKey, model }`:

| Model id | Provider | Key |
| --- | --- | --- |
| `openrouter:<model>` | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` |
| `kilo:<model>` | `https://ai-gateway.kilo.ai/api/v1` | `KILO_API_KEY` |
| `deepseek-v3.2` | `DEEPSEEK_ENDPOINT` | `DEEPSEEK_API_KEY` |
| `grok-4.1-fast` | `GROK_ENDPOINT` | `GROK_API_KEY` |
| `kimi-k2.6` | `KIMI_ENDPOINT` | `KIMI_API_KEY` |
| Azure fallback | `AZURE_OPENAI_ENDPOINT` | `AZURE_OPENAI_API_KEY` |

The default is `deepseek-v3.2`. `models.list` fetches and caches the gateway catalog; `models.status` reports which providers are configured so the UI can show the offline fallback.

**Offline model** (`runtime/local-model.js`): when no endpoint/key resolves, `callAIWithTools` delegates to a deterministic model that emits the same tool-call sequence for the same conversation. It picks a working static app shape (landing page, dashboard, todo, blog, etc.) from the brief and writes complete `index.html` / CSS / JS files. This keeps missions, the swarm dashboard, and e2e tests reproducible without credentials.

## Data model

Defined in `backend/functions/schema.ts`. Groups:

- **Projects and files** — `projects`, `files`, `githubSettings`
- **Chat** — `sessions`, `messages`, `chatMessages`
- **Agent system** — `missions`, `agentRuns`, `toolCalls`, `agentThoughts`, `agentMessages`
- **Intelligence** — `memories`, `retrospectives`, `suggestions`, `userPersonality`
- **Git and deploys** — `gitBranches`, `projectSnapshots`, `ecosystemPublishes`, `canaryDeploys`
- **Costs and limits** — `costEntries`, `subscriptions`, `usageRecords`, `rateLimitEvents`
- **Sharing and runtime** — `projectShares`, `terminalOutput`
- **Collaboration** — `collabMessages`
- **Analysis** — `debates`, `forensicReports`

See [SCHEMA_ADDITIONS.md](./SCHEMA_ADDITIONS.md) for the tables added on top of the starter schema.

## Frontend architecture

Routes (`src/App.tsx`):

| Route | Page |
| --- | --- |
| `/` | Landing |
| `/login`, `/signup` | Auth (public-only) |
| `/pricing` | Plans and Stripe checkout |
| `/ide` | The IDE (protected) |
| `/swarm` | Swarm dashboard (protected) |
| `*` | redirect to `/` |

`SettingsPage` and `DashboardPage` exist in `src/pages/` but are **not routed**; account settings are not reachable from the running app today.

IDE layout (`src/pages/IDEPage.tsx`):

- **Top bar** — project switcher, deploy, env, GitHub, import, templates, prompts, snippets, voice, share, screenshot-to-code.
- **Primary views** — AI chat (with the session model picker), code editor (Monaco), files, agents.
- **Secondary panels (25)** — preview, search, ideas, memory, history, context, advisor, tests, debate, deps, critic, prompts, trainer, live preview, profiler, collab, refactor, voice→app, API test, themes, branches, activity, git, costs, terminal.
- **Mobile** — primary tabs plus a secondary "more" sheet; `MobileBuilder` provides a reduced builder view.
- **Cross-cutting** — command palette (`Ctrl/Cmd+K`), keyboard shortcuts, notification center, settings, cost bar, error boundary.

State comes from the backend through `useQuery`; there is no global client store. Mutations trigger SSE invalidation, so all open views refresh after a write.

## Preview and sharing

`PreviewPanel` builds an HTML document by:

1. finding `index.html`,
2. concatenating every `.css` file into a `<style>` block,
3. concatenating every `.js` file (excluding configs/tests) into a `<script>` block,
4. injecting an error bridge that forwards `window.onerror`, unhandled rejections, and `console.error` to the parent.

It renders that string in a sandboxed iframe (`srcDoc`). Consequences: no bundler, no module resolution, no TSX compilation, no dependency install. Static projects work; build-based projects do not.

Share links: `previews.createShareLink` writes a `projectShares` row (token, expiry, optional password hash, view count). `functions/http.ts` serves the same rendered preview at `/preview/<token>` and increments the view count. The UI builds a `https://preview.codeforge.dev/p/<token>` URL that is not hosted — the working link is the backend's `/preview/<token>`.

Auto-fix: the IDE listens for preview errors, debounces 3 seconds, and sends an `AUTO-FIX` chat prompt describing up to five errors. The agent then edits files through the normal tool loop.

## Integrations

| Integration | Module | Notes |
| --- | --- | --- |
| GitHub | `github.ts` | REST with a per-user token; list repos, import files, commit a file, create branches/PRs, read settings |
| Stripe | `subscriptions.ts`, `http.ts` | Checkout Sessions; webhook parses events but does not verify signatures |
| E2B | `terminal.ts` | Cloud sandbox when `E2B_API_KEY` is set; local `/tmp` fallback otherwise |
| Vision | `vision.ts` | Screenshot analysis via OpenAI/Azure vision |
| Viktor Spaces | `ViktorSpacesEmail.ts`, `viktorTools.ts` | Optional email and search tools; no-ops without credentials |

## Security and isolation notes

- Generated previews run in a sandboxed iframe with `srcDoc`; they are not given access to the IDE origin's storage.
- Share links are public by design and may carry a password hash; expiry and active flags are checked on every request.
- Auth sessions are random 32-byte tokens stored server-side; passwords use scrypt with per-user salts.
- GitHub tokens are stored in the document store in plain text — treat the store as sensitive and do not commit it (`backend/data/` is gitignored).
- The local runtime has no per-document access control beyond what each function enforces; every public function must check `getAuthUserId` itself.
- Stripe webhook signatures are not verified yet; do not expose the webhook publicly until that is fixed.

## Extending the system

**Add a backend function**

1. Create or edit a module in `backend/functions/`.
2. Export `query` / `mutation` / `action` (or the `internal*` variants) with `args` validators and a `handler(ctx, args)`.
3. Restart or let the watcher rebuild; the function is callable as `api.<module>.<name>` from the frontend.
4. Check auth inside the handler; there is no implicit scoping.

**Add an agent tool**

1. Add the tool schema to `AGENT_TOOLS` in `engine.ts`.
2. Handle it in the tool-execution switch, writing a `toolCalls` row and returning a compact result string.
3. Keep results small — they are appended to the model conversation on every iteration.

**Add a model provider**

1. Extend `providers.js` with a base URL + key lookup and a model-id prefix.
2. Expose the catalog through `models.list` / `models.status` if it should appear in the picker.

## Divergence from the original v2 design

The original design documents (kept in git history) assumed a hosted Convex deployment, an Azure model trio, and a `run_command` tool backed by a real sandbox. Today:

- Convex is replaced by the local runtime; the modules and schema are unchanged in shape.
- Model access is gateway-first (OpenRouter/Kilo) with legacy endpoints optional and a deterministic offline fallback.
- `run_command` and the real build sandbox are **not implemented**; the terminal is a separate E2B/local-shell feature, not an agent tool.
- Deploy is export/GitHub-Pages oriented rather than a hosting API integration.
