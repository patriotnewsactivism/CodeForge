# Backend functions

This directory contains the app's server-side modules. They are written in Convex style but run on the **local runtime** (`backend/server.js` + `backend/runtime/`), so the app boots without a cloud deployment.

## How a module is loaded

- `backend/runtime/load.js` bundles every `backend/functions/*.ts` with esbuild.
- Imports of `convex/values`, `convex/server`, `@convex-dev/auth/server`, and the Password provider are rewritten to files in `backend/shims/`.
- The bundle becomes a registry of `module.function` entries, plus any HTTP routes declared in `http.ts`.
- `backend/server.js` watches this directory and rebuilds the registry on change. If a build fails, the previous registry stays active and the error is logged.

Because of the shims, **validators are inert**. `v.string()`, `v.id(...)`, `returns`, etc. are markers kept for shape and future migration; the local runtime stores plain JSON and does not validate arguments. Validate anything security-relevant inside the handler.

## Anatomy of a function

```ts
import { v } from "convex/values";
import { query, mutation, action } from "./_generated/server";
import { getAuthUserId } from "@convex-dev/auth/server";

export const listByProject = query({
  args: { projectId: v.id("projects") },
  handler: async (ctx, { projectId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");
    return await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", projectId))
      .collect();
  },
});
```

Builders available from `./_generated/server`:

| Builder | Use |
| --- | --- |
| `query` | Read-only function callable from the client |
| `mutation` | Write function callable from the client |
| `action` | Function that can do I/O (fetch, external APIs) |
| `internalQuery` / `internalMutation` / `internalAction` | Same execution, intended for server-to-server calls |
| `httpAction` / `httpRouter` | HTTP endpoints (see `http.ts`) |

> **Access control warning.** The local server resolves any `module.function` in the registry, including `internal*` ones. There is no separate internal namespace enforcement. Every handler must authenticate and authorize explicitly with `getAuthUserId(ctx)` and ownership checks.

## The `ctx` object

Implemented in `backend/runtime/context.js`:

| Member | Behaviour |
| --- | --- |
| `ctx.db.get(id)` / `get(table, id)` | Read a document |
| `ctx.db.insert(table, doc)` | Insert; returns `table:seq` id |
| `ctx.db.patch(id, partial)` | Shallow merge |
| `ctx.db.replace(id, doc)` | Replace document |
| `ctx.db.delete(id)` | Delete |
| `ctx.db.query(table)` | Query builder (below) |
| `ctx.auth.getUserIdentity()` | `{ subject, sessionId, email, name, tokenIdentifier, issuer }` or `null` |
| `ctx.runQuery` / `runMutation` / `runAction` | Nested calls (depth limit 12) |
| `ctx.scheduler.runAfter(ms, ref, args)` | Deferred call |
| `ctx.scheduler.runAt(ts, ref, args)` | Call at a timestamp |
| `ctx.scheduler.cancel(id)` | Cancel a scheduled call |
| `ctx.storage.*` | Stubs; file storage is not available locally |

Query builder subset:

```ts
ctx.db.query("files")
  .withIndex("by_project", (q) => q.eq("projectId", id))
  .filter((q) => q.eq(q.field("type"), "file"))
  .order("desc")
  .take(50);
// also: .first(), .unique(), .collect(), .paginate(), .count()
```

`withIndex` ignores the index name and applies its `eq` filters in memory. Filter helpers include `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `and`, `or`.

## Auth

- The local server implements `signUp` / `signIn` / `signOut` / `me` with scrypt hashes and random session tokens (`backend/data/db.json`, `sessions` map).
- The client sends `Authorization: Bearer <token>`.
- `getAuthUserId(ctx)` comes from the auth shim and returns the session's user id.
- `backend/functions/auth.ts` still declares the Convex Auth `Password` provider so the module shape is preserved; `AUTH_PRIVATE_KEY` / `JWT_PRIVATE_KEY` are only needed by a hosted Convex deployment.

## HTTP actions

Declare routes in `http.ts`:

```ts
const http = httpRouter();

http.route({
  path: "/preview",
  method: "GET",
  handler: httpAction(async (ctx, req) => new Response("ok")),
});
```

The server exposes them at:

- `/http<path>` for every declared route (for example `/http/preview`)
- `/preview` and `/preview/*` directly, for share links

A route may use `path` or `pathPrefix`. Handlers receive `(ctx, Request)` and must return a `Response`.

## Calling functions from the frontend

```ts
import { useQuery, useMutation, useAction } from "@/lib/backend/react";
import { api } from "../../backend/functions/_generated/api";

const files = useQuery(api.files.listByProject, { projectId });
const create = useMutation(api.files.create);
await create({ projectId, path: "index.html", content: "<h1>Hi</h1>" });
```

`api` is a proxy that turns `api.module.function` into a `{ __module, __name }` descriptor; it does not check that the function exists until the call is made. Queries re-run when the backend broadcasts a change over SSE.

## Adding a function

1. Add the export to an existing module or create a new `.ts` file here.
2. Check auth and ownership inside the handler.
3. Let the watcher reload (or restart `npm run backend`).
4. Call it as `api.<module>.<name>` from the frontend.

## Conventions

- Keep handlers small; put shared logic in a helper module.
- Return plain JSON-serializable values.
- For long work, write progress to a table (the UI re-renders over SSE) rather than holding the request open.
- Actions may call external APIs; queries must stay side-effect free.
- Add a table to `schema.ts` before inserting into it (the store creates tables lazily, but the declaration keeps intent clear).
