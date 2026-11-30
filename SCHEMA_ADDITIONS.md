# Schema additions

The tables below were added on top of the starter schema for the agent system, intelligence layer, billing, sharing, and analysis features. They are **already merged** into [`backend/functions/schema.ts`](./backend/functions/schema.ts); this document is a reference, not a patch to apply.

> **Local runtime note.** The schema is declarative here. The local document store (`backend/runtime/store.js`) does not create real indexes: `withIndex(name, q => q.eq(field, value))` applies the `eq` filters in memory and ignores the index name. Index declarations matter only if the backend is moved back to a database that enforces them.

## Agent system

| Table | Purpose | Indexes |
| --- | --- | --- |
| `missions` | One user request: prompt, status (`planning`/`running`/`paused`/`completed`/`failed`), plan, totals, timestamps | `by_user`, `by_project`, `by_session` |
| `agentRuns` | One agent execution: role, model, status, depth, parent, loop iteration, tokens, cost, result/error | `by_mission`, `by_parent`, `by_project`, `by_mission_status` |
| `toolCalls` | Audit trail of every tool call: name, input, output, status, file, child agent, timing | `by_agent`, `by_mission`, `by_mission_time` |
| `agentThoughts` | Streaming reasoning per iteration: phase (`thinking`/`acting`/`observing`/`reflecting`), content | `by_agent`, `by_mission`, `by_mission_time` |
| `agentMessages` | Inter-agent communication: type (`context`/`warning`/`dependency`/`handoff`/`conflict`), read flag | `by_mission`, `by_recipient` |

## Intelligence layer

| Table | Purpose | Indexes |
| --- | --- | --- |
| `memories` | Persistent project learnings injected into agent prompts: category, content, confidence, importance, usage counters, source mission, tags, active flag | `by_project`, `by_project_active` |
| `retrospectives` | Post-mission analysis: summary, wins, issues, key learning, score, cost | `by_mission`, `by_project` |
| `suggestions` | AI-generated improvement ideas: title, description, category, priority, prompt, status | `by_project`, `by_project_status` |
| `debates` | Debate engine output: proposal, verdict, proponent/opponent arguments, moderator reasoning, refinements, confidence | `by_session`, `by_user` |
| `forensicReports` | Failure analysis: error output, root cause, confidence, category, severity, affected file count | `by_session`, `by_user` |

## Billing and usage

| Table | Purpose | Indexes |
| --- | --- | --- |
| `subscriptions` | Active plan plus the resolved limits (requests/hour/day, missions/day, concurrent agents, files, projects, compute budget), Stripe ids, period dates | `by_user`, `by_stripe_customer`, `by_stripe_subscription` |
| `usageRecords` | Rolling counters per user and period (`daily` `YYYY-MM-DD`, `hourly` `YYYY-MM-DDTHH`): AI requests, missions, agents, tokens, cost | `by_user_period` |
| `rateLimitEvents` | Throttle/block/budget events with reason and timestamp | `by_user` |
| `costEntries` | Per-call cost ledger: user, mission, agent run, model, tokens, cost, operation | `by_user` |

## Sharing and runtime

| Table | Purpose | Indexes |
| --- | --- | --- |
| `projectShares` | Public preview links: token, expiry, optional password hash, active flag, view count | `by_project`, `by_token` |
| `terminalOutput` | Streamed terminal lines per project/terminal, plus a `done` flag | `by_terminal` |
| `projectSnapshots` | Intended rollback points: mission, label, file count, timestamp | `by_project` |

> `projectSnapshots` currently has **no writer**, and the rollback UI calls functions that are not implemented (`projects.createSnapshot`, `projects.rollbackToMission`). Treat rollback as a planned feature.

## Git, publishing, and collaboration

| Table | Purpose | Indexes |
| --- | --- | --- |
| `gitBranches` | Intended branch-per-mission tracking: branch, base, status, commits, PR URL | `by_mission`, `by_project` |
| `ecosystemPublishes` | Record of a "publish to ecosystem" action: project, optional file, target app/domain, publisher, time | `by_project`, `by_target` |
| `collabMessages` | Project-scoped collaboration chat: author, display name, text, timestamp | `by_project`, `by_project_time` |
| `canaryDeploys` | Canary deployment state: target URL, health path, stages, current stage, error rate, p95 latency, last status | `by_project`, `by_user` |

> `gitBranches` has no writer today. Branch and PR creation go directly through the GitHub API (`github.createBranch`, `github.createPullRequest`).

## Personality

| Table | Purpose | Indexes |
| --- | --- | --- |
| `userPersonality` | Selected agent personality per user: personality id, system prompt, updated time | `by_user` |

## Core tables (unchanged shape)

For context, the original tables remain:

| Table | Purpose |
| --- | --- |
| `projects` | User projects, optional GitHub repo/branch, last sync time |
| `files` | Project files: path, name, type (`file`/`folder`), content, language, size, last modifier |
| `sessions` | Chat sessions per user/project with model and cost totals |
| `messages` | Chat messages: role, content, model, tokens, cost, optional mission id |
| `githubSettings` | Per-user GitHub token, username, avatar |

Auth tables come from the shimmed Convex Auth layer (`users`, `authAccounts`, `authSessions`, and related tables).

## Adding a table

1. Add a `defineTable({...})` block to `backend/functions/schema.ts` with the validators and indexes the feature needs.
2. Write functions that insert/read it (see `backend/functions/README.md`).
3. Restart the backend (or let the watcher reload). The store creates the table lazily on first insert; no migration is required for a new table.
4. Removing or renaming a field is **not** migrated — existing documents keep old keys. Plan a backfill if the shape changes.
