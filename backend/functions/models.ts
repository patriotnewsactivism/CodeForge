/**
 * Model catalog for the swarm.
 *
 * OpenRouter and the Kilo Gateway are both OpenAI-compatible, so the swarm can
 * run any of their models by id (`openrouter:<model>` / `kilo:<model>`). The
 * catalog is fetched server-side and cached; `status` reports which provider
 * keys are configured so the dashboard can show the offline fallback.
 */
import { v } from "convex/values";
import { action, query } from "./_generated/server";
import { fetchCatalog, providerStatus } from "../runtime/providers.js";

export const list = action({
  args: { refresh: v.optional(v.boolean()) },
  handler: async (_ctx, { refresh }) => {
    return await fetchCatalog({ force: Boolean(refresh) });
  },
});

export const status = query({
  args: {},
  handler: async () => providerStatus(),
});
