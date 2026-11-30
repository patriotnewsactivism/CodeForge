/**
 * Swarm dashboard API.
 *
 * Read side: a user's missions with their agents, live thoughts, tool calls
 * and inter-agent messages — everything the dashboard streams while a swarm
 * works. Write side: launch a mission from the dashboard with a chosen model.
 *
 * Every backend write bumps the store version, so the client's queries re-run
 * and the dashboard stays live without polling.
 */
import { v } from "convex/values";
import { action, query } from "./_generated/server";
import { api } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import { DEFAULT_MODEL_ID } from "../runtime/providers.js";

const sum = (rows: any[], pick: (row: any) => number) =>
  rows.reduce((total, row) => total + (pick(row) || 0), 0);

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) {
      return {
        missions: [],
        stats: { missions: 0, running: 0, agents: 0, runningAgents: 0, toolCalls: 0, tokens: 0, cost: 0 },
      };
    }

    const missions = await ctx.db
      .query("missions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(25);

    const ids = new Set(missions.map((m: any) => m._id));
    const agents = (await ctx.db.query("agentRuns").collect()).filter((a: any) => ids.has(a.missionId));
    const toolCalls = (await ctx.db.query("toolCalls").collect()).filter((t: any) => ids.has(t.missionId));

    const rows = missions.map((mission: any) => {
      const own = agents.filter((a: any) => a.missionId === mission._id);
      const calls = toolCalls.filter((t: any) => t.missionId === mission._id);
      return {
        _id: mission._id,
        prompt: mission.prompt,
        status: mission.status,
        startedAt: mission.startedAt,
        completedAt: mission.completedAt ?? null,
        totalAgents: mission.totalAgents ?? own.length,
        totalFiles: mission.totalFiles ?? 0,
        totalCost: mission.totalCost ?? sum(own, (a) => a.cost),
        agentCount: own.length,
        runningAgents: own.filter((a: any) => a.status === "running").length,
        completedAgents: own.filter((a: any) => a.status === "completed").length,
        failedAgents: own.filter((a: any) => a.status === "failed").length,
        writes: calls.filter((t: any) => t.toolName === "create_file" || t.toolName === "edit_file").length,
        tokens: sum(own, (a) => a.totalTokens),
      };
    });

    return {
      missions: rows,
      stats: {
        missions: rows.length,
        running: rows.filter((m: any) => m.status === "running" || m.status === "planning").length,
        agents: agents.length,
        runningAgents: agents.filter((a: any) => a.status === "running").length,
        toolCalls: toolCalls.length,
        tokens: sum(agents, (a) => a.totalTokens),
        cost: sum(agents, (a) => a.cost),
      },
    };
  },
});

export const mission = query({
  args: { missionId: v.id("missions") },
  handler: async (ctx, { missionId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;

    const record = await ctx.db.get(missionId);
    if (!record || record.userId !== userId) return null;

    const agents = await ctx.db
      .query("agentRuns")
      .withIndex("by_mission", (q) => q.eq("missionId", missionId))
      .collect();

    const thoughts = await ctx.db
      .query("agentThoughts")
      .withIndex("by_mission", (q) => q.eq("missionId", missionId))
      .collect();

    const toolCalls = await ctx.db
      .query("toolCalls")
      .withIndex("by_mission", (q) => q.eq("missionId", missionId))
      .collect();

    const messages = await ctx.db
      .query("agentMessages")
      .withIndex("by_mission", (q) => q.eq("missionId", missionId))
      .collect();

    const files = await ctx.db
      .query("files")
      .withIndex("by_project", (q) => q.eq("projectId", record.projectId))
      .collect();

    const byTimeDesc = (a: any, b: any) => (b.timestamp || b.startedAt || 0) - (a.timestamp || a.startedAt || 0);

    return {
      mission: record,
      agents: agents.sort((a: any, b: any) => a._creationTime - b._creationTime),
      thoughts: thoughts.sort(byTimeDesc).slice(0, 120),
      toolCalls: toolCalls.sort(byTimeDesc).slice(0, 120),
      messages: messages.sort((a: any, b: any) => (a.timestamp || 0) - (b.timestamp || 0)).slice(-40),
      files: files
        .filter((f: any) => f.type === "file")
        .map((f: any) => ({
          _id: f._id,
          path: f.path,
          language: f.language || "",
          size: f.size || 0,
          lastModifiedBy: f.lastModifiedBy || "",
        })),
    };
  },
});

export const launch = action({
  args: {
    prompt: v.string(),
    model: v.optional(v.string()),
    projectId: v.optional(v.id("projects")),
  },
  handler: async (ctx, { prompt, model, projectId }) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Not authenticated");

    const text = String(prompt || "").trim();
    if (!text) throw new Error("Describe what the swarm should build");

    let targetProject = projectId;
    if (!targetProject) {
      targetProject = await ctx.runMutation(api.chat.autoCreateProject, { userId });
    }

    const chosen = model || DEFAULT_MODEL_ID;
    const sessionId = await ctx.runMutation(api.sessions.create, {
      name: `Swarm ${new Date().toLocaleString()}`,
      model: chosen,
      projectId: targetProject,
    });

    const result = await ctx.runAction(api.chat.send, {
      sessionId,
      projectId: targetProject,
      message: text,
      model: chosen,
    });

    return {
      missionId: result?.missionId ?? null,
      mode: result?.mode ?? "chat",
      projectId: targetProject,
      response: result?.response ?? "",
    };
  },
});
