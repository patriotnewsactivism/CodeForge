import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowLeft,
  Bot,
  CheckCircle2,
  CircleDashed,
  Clock,
  Cpu,
  FileCode2,
  Loader2,
  MessageSquare,
  Play,
  Radio,
  Sparkles,
  Users,
  Wrench,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ModelPicker, type SwarmModel } from "@/components/swarm/ModelPicker";
import { useAction, useQuery } from "@/lib/backend/react";
import { api } from "../../backend/functions/_generated/api";
import { cn } from "@/lib/utils";

// ─── Helpers ────────────────────────────────────────────────────

const STATUS: Record<string, { label: string; dot: string; text: string }> = {
  planning: { label: "Planning", dot: "bg-sky-400", text: "text-sky-300" },
  running: { label: "Running", dot: "bg-emerald-400", text: "text-emerald-300" },
  queued: { label: "Queued", dot: "bg-white/40", text: "text-white/60" },
  waiting: { label: "Waiting", dot: "bg-amber-400", text: "text-amber-300" },
  completed: { label: "Completed", dot: "bg-emerald-500", text: "text-emerald-300" },
  failed: { label: "Failed", dot: "bg-red-400", text: "text-red-300" },
  paused: { label: "Paused", dot: "bg-white/40", text: "text-white/60" },
};

const statusOf = (status: string) => STATUS[status] || STATUS.queued;

function timeAgo(timestamp?: number | null) {
  if (!timestamp) return "";
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const formatCost = (cost?: number | null) =>
  !cost ? "$0.00" : cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(2)}`;

const formatTokens = (tokens?: number | null) =>
  !tokens ? "0" : tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(tokens);

function StatusDot({ status }: { status: string }) {
  const meta = statusOf(status);
  const live = status === "running" || status === "planning";
  return (
    <span className="relative flex size-2 shrink-0">
      {live && (
        <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", meta.dot)} />
      )}
      <span className={cn("relative inline-flex size-2 rounded-full", meta.dot)} />
    </span>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-white/40">
        <Icon className="size-3" /> {label}
      </div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums text-white/90">
        {value}
      </div>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────

export default function SwarmPage() {
  const navigate = useNavigate();
  const overview = useQuery(api.swarm.overview);
  const providerStatus = useQuery(api.models.status);
  const listModels = useAction(api.models.list);
  const launch = useAction(api.swarm.launch);

  const [models, setModels] = useState<SwarmModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [model, setModel] = useState("deepseek-v3.2");
  const [prompt, setPrompt] = useState("");
  const [launching, setLaunching] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const detail = useQuery(
    api.swarm.mission,
    selectedId ? { missionId: selectedId } : "skip",
  );

  useEffect(() => {
    let cancelled = false;
    listModels({})
      .then((catalog: SwarmModel[]) => {
        if (cancelled) return;
        setModels(Array.isArray(catalog) ? catalog : []);
      })
      .catch(() => {})
      .finally(() => !cancelled && setModelsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [listModels]);

  const missions = overview?.missions ?? [];
  const stats = overview?.stats;

  useEffect(() => {
    if (!selectedId && missions.length > 0) setSelectedId(missions[0]._id);
  }, [missions, selectedId]);

  const agentTitles = useMemo(() => {
    const map: Record<string, string> = {};
    (detail?.agents ?? []).forEach((agent: any) => {
      map[agent._id] = agent.title;
    });
    return map;
  }, [detail]);

  const feed = useMemo(() => {
    if (!detail) return [];
    const thoughts = (detail.thoughts ?? []).map((thought: any) => ({
      key: `t-${thought._id}`,
      at: thought.timestamp || 0,
      kind: "thought" as const,
      phase: thought.phase as string,
      agentRunId: thought.agentRunId as string,
      text: thought.content as string,
      status: "",
    }));
    const calls = (detail.toolCalls ?? []).map((call: any) => ({
      key: `c-${call._id}`,
      at: call.startedAt || 0,
      kind: "tool" as const,
      phase: "",
      agentRunId: call.agentRunId as string,
      text: `${call.toolName}${call.filePath ? ` · ${call.filePath}` : ""}`,
      status: call.status as string,
    }));
    return [...thoughts, ...calls].sort((a, b) => b.at - a.at).slice(0, 80);
  }, [detail]);

  async function handleLaunch() {
    if (!prompt.trim() || launching) return;
    setLaunching(true);
    try {
      const result = await launch({ prompt: prompt.trim(), model });
      if (result?.missionId) {
        setSelectedId(result.missionId);
        setPrompt("");
        toast.success("Swarm launched — watch the agents below");
      } else {
        toast.error(result?.response || "The swarm did not start a mission");
      }
    } catch (error: any) {
      toast.error(error?.message?.slice(0, 160) || "Could not launch the swarm");
    } finally {
      setLaunching(false);
    }
  }

  const providerBadges = [
    { key: "openrouter", label: "OpenRouter", ready: providerStatus?.openrouter },
    { key: "kilo", label: "Kilo", ready: providerStatus?.kilo },
  ];

  return (
    <div className="min-h-screen bg-[#07070c] text-white">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-white/5 bg-[#07070c]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3">
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1 text-xs text-white/50 hover:text-white"
            onClick={() => navigate("/ide")}
          >
            <ArrowLeft className="size-3.5" /> IDE
          </Button>
          <div>
            <h1 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
              <Radio className="size-4 text-emerald-400" /> Swarm Control
            </h1>
            <p className="text-[11px] text-white/40">
              Watch every agent think, act and ship files
            </p>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              <span className="relative flex size-1.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                <span className="relative inline-flex size-1.5 rounded-full bg-emerald-400" />
              </span>
              Live
            </span>
            {providerBadges.map((provider) => (
              <Badge
                key={provider.key}
                variant="outline"
                className={cn(
                  "px-2 py-0 text-[10px]",
                  provider.ready
                    ? "border-emerald-500/30 text-emerald-300"
                    : "border-white/10 text-white/40",
                )}
              >
                {provider.label} {provider.ready ? "connected" : "no key"}
              </Badge>
            ))}
            {!providerStatus?.openrouter && !providerStatus?.kilo && (
              <Badge
                variant="outline"
                className="border-amber-500/30 px-2 py-0 text-[10px] text-amber-300"
              >
                Offline model fallback
              </Badge>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1600px] gap-4 p-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left rail: launch + missions */}
        <aside className="space-y-4">
          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/80">
              <Sparkles className="size-3.5 text-emerald-400" /> Launch a swarm
            </h2>
            <Textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  handleLaunch();
                }
              }}
              placeholder="Describe what the swarm should build…"
              rows={3}
              className="mb-2 resize-none border-white/10 bg-white/5 text-xs text-white placeholder:text-white/30"
            />
            <div className="mb-2">
              <ModelPicker
                models={models}
                value={model}
                onChange={setModel}
                loading={modelsLoading}
              />
            </div>
            <Button
              className="h-8 w-full gap-1.5 bg-emerald-500 text-xs font-semibold text-emerald-950 hover:bg-emerald-400"
              disabled={launching || !prompt.trim()}
              onClick={handleLaunch}
            >
              {launching ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Play className="size-3.5" />
              )}
              {launching ? "Dispatching agents…" : "Launch swarm"}
            </Button>
            <p className="mt-2 text-[10px] leading-relaxed text-white/30">
              {models.length} models available. Missions run through the local
              engine; without a provider key the offline model answers.
            </p>
          </section>

          <section>
            <h2 className="mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold text-white/70">
              <Clock className="size-3.5 text-white/40" /> Missions
              <span className="ml-auto text-[10px] font-normal text-white/30">
                {missions.length}
              </span>
            </h2>
            <div className="max-h-[calc(100vh-380px)] space-y-1.5 overflow-y-auto pr-1">
              {missions.length === 0 && (
                <p className="rounded-lg border border-dashed border-white/10 px-3 py-6 text-center text-[11px] text-white/35">
                  No missions yet. Launch one above.
                </p>
              )}
              {missions.map((mission: any) => {
                const meta = statusOf(mission.status);
                return (
                  <button
                    key={mission._id}
                    type="button"
                    onClick={() => setSelectedId(mission._id)}
                    className={cn(
                      "w-full rounded-lg border px-2.5 py-2 text-left transition",
                      selectedId === mission._id
                        ? "border-emerald-500/30 bg-emerald-500/[0.07]"
                        : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05]",
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <StatusDot status={mission.status} />
                      <span className="min-w-0 flex-1 truncate text-[11px] text-white/80">
                        {mission.prompt}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-white/35">
                      <span className={meta.text}>{meta.label}</span>
                      <span>{mission.agentCount} agents</span>
                      <span>{mission.writes} writes</span>
                      <span className="ml-auto">{timeAgo(mission.startedAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </aside>

        {/* Right: live mission view */}
        <section className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            <Stat icon={Activity} label="Missions" value={String(stats?.missions ?? 0)} />
            <Stat icon={Radio} label="Running" value={String(stats?.running ?? 0)} />
            <Stat icon={Users} label="Agents" value={String(stats?.agents ?? 0)} />
            <Stat icon={Loader2} label="Active" value={String(stats?.runningAgents ?? 0)} />
            <Stat icon={Wrench} label="Actions" value={String(stats?.toolCalls ?? 0)} />
            <Stat icon={Cpu} label="Tokens" value={formatTokens(stats?.tokens)} />
            <Stat icon={Sparkles} label="Cost" value={formatCost(stats?.cost)} />
          </div>

          {!detail ? (
            <div className="flex h-72 flex-col items-center justify-center rounded-xl border border-dashed border-white/10 text-white/35">
              <Bot className="mb-2 size-8 opacity-40" />
              <p className="text-xs">Select a mission to watch its swarm.</p>
            </div>
          ) : (
            <>
              {/* Mission header */}
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <StatusDot status={detail.mission.status} />
                      <Badge
                        variant="outline"
                        className={cn(
                          "px-1.5 py-0 text-[10px]",
                          statusOf(detail.mission.status).text,
                        )}
                      >
                        {statusOf(detail.mission.status).label}
                      </Badge>
                      <span className="text-[10px] text-white/35">
                        started {timeAgo(detail.mission.startedAt)}
                        {detail.mission.completedAt
                          ? ` · finished ${timeAgo(detail.mission.completedAt)}`
                          : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-white/75">
                      {detail.mission.prompt}
                    </p>
                  </div>
                </div>
              </div>

              {/* Agents */}
              <div>
                <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/70">
                  <Users className="size-3.5 text-white/40" /> Agents
                  <span className="text-[10px] font-normal text-white/30">
                    {detail.agents.length}
                  </span>
                </h2>
                <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {detail.agents.map((agent: any) => {
                    const meta = statusOf(agent.status);
                    return (
                      <div
                        key={agent._id}
                        className="rounded-lg border border-white/10 bg-white/[0.02] p-2.5"
                      >
                        <div className="flex items-center gap-1.5">
                          <StatusDot status={agent.status} />
                          <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-white/85">
                            {agent.title}
                          </span>
                          <Badge
                            variant="outline"
                            className="border-white/10 px-1 py-0 text-[9px] text-white/50"
                          >
                            {agent.role}
                          </Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-white/35">
                          {agent.description}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] text-white/40">
                          <span className="flex items-center gap-0.5">
                            <Cpu className="size-2.5" />
                            {String(agent.model).replace(/^[a-z]+:/, "")}
                          </span>
                          <span className={meta.text}>{meta.label}</span>
                          <span>{agent.filesCreated ?? 0} files</span>
                          <span>{formatTokens(agent.totalTokens)} tok</span>
                          <span>{formatCost(agent.cost)}</span>
                          <span>depth {agent.depth}</span>
                        </div>
                        {agent.result && (
                          <p className="mt-1 line-clamp-2 text-[10px] text-emerald-300/70">
                            {agent.result}
                          </p>
                        )}
                        {agent.error && (
                          <p className="mt-1 line-clamp-2 text-[10px] text-red-300/80">
                            {agent.error}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {detail.agents.length === 0 && (
                    <p className="col-span-full rounded-lg border border-dashed border-white/10 px-3 py-6 text-center text-[11px] text-white/35">
                      No agents spawned yet.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                {/* Live feed */}
                <div>
                  <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/70">
                    <Activity className="size-3.5 text-white/40" /> Live activity
                    <span className="text-[10px] font-normal text-white/30">
                      {feed.length}
                    </span>
                  </h2>
                  <div className="max-h-[520px] space-y-1 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.02] p-2">
                    {feed.length === 0 && (
                      <p className="px-2 py-6 text-center text-[11px] text-white/35">
                        Waiting for the first agent action…
                      </p>
                    )}
                    {feed.map((item) => (
                      <div
                        key={item.key}
                        className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-white/[0.03]"
                      >
                        <span className="mt-0.5 shrink-0">
                          {item.kind === "tool" ? (
                            item.status === "error" ? (
                              <XCircle className="size-3 text-red-400" />
                            ) : item.status === "executing" ? (
                              <Loader2 className="size-3 animate-spin text-amber-400" />
                            ) : (
                              <Wrench className="size-3 text-emerald-400" />
                            )
                          ) : item.phase === "thinking" ? (
                            <Sparkles className="size-3 text-sky-400" />
                          ) : item.phase === "acting" ? (
                            <Wrench className="size-3 text-emerald-400" />
                          ) : item.phase === "observing" ? (
                            <CircleDashed className="size-3 text-white/40" />
                          ) : (
                            <CheckCircle2 className="size-3 text-emerald-400" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] leading-relaxed text-white/70">
                            {item.text}
                          </p>
                          <p className="text-[9px] text-white/30">
                            {agentTitles[item.agentRunId] || "agent"}
                            {item.phase ? ` · ${item.phase}` : ""} ·{" "}
                            {timeAgo(item.at)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right column: messages + files */}
                <div className="space-y-4">
                  <div>
                    <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/70">
                      <MessageSquare className="size-3.5 text-white/40" /> Agent
                      messages
                    </h2>
                    <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.02] p-2">
                      {(detail.messages ?? []).length === 0 && (
                        <p className="px-1 py-4 text-center text-[10px] text-white/30">
                          No inter-agent messages.
                        </p>
                      )}
                      {(detail.messages ?? []).map((message: any) => (
                        <div
                          key={message._id}
                          className="rounded-md bg-white/[0.03] px-2 py-1.5"
                        >
                          <div className="flex items-center gap-1.5 text-[9px] text-white/35">
                            <Badge
                              variant="outline"
                              className="border-white/10 px-1 py-0 text-[8px] text-white/50"
                            >
                              {message.type}
                            </Badge>
                            <span className="truncate">
                              {agentTitles[message.fromAgentId] || "agent"} →{" "}
                              {message.toAgentId
                                ? agentTitles[message.toAgentId] || "agent"
                                : "all"}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] leading-relaxed text-white/65">
                            {message.content}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h2 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-white/70">
                      <FileCode2 className="size-3.5 text-white/40" /> Project
                      files
                      <span className="text-[10px] font-normal text-white/30">
                        {(detail.files ?? []).length}
                      </span>
                    </h2>
                    <div className="max-h-60 overflow-y-auto rounded-xl border border-white/10 bg-white/[0.02] p-2">
                      {(detail.files ?? []).length === 0 && (
                        <p className="px-1 py-4 text-center text-[10px] text-white/30">
                          Agents haven't written files yet.
                        </p>
                      )}
                      {(detail.files ?? []).map((file: any) => (
                        <div
                          key={file._id}
                          className="flex items-center gap-1.5 rounded px-1.5 py-1 text-[10px] text-white/60 hover:bg-white/[0.03]"
                        >
                          <FileCode2 className="size-3 shrink-0 text-white/30" />
                          <span className="truncate font-mono">{file.path}</span>
                          <span className="ml-auto shrink-0 text-[9px] text-white/25">
                            {file.size} B
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
