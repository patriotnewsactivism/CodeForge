import { useMemo, useState } from "react";
import { Check, ChevronDown, Gift, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export interface SwarmModel {
  id: string;
  label: string;
  provider: string;
  free?: boolean;
  context?: number;
  description?: string;
}

const PROVIDERS = [
  { id: "all", label: "All" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "kilo", label: "Kilo" },
  { id: "builtin", label: "Built-in" },
];

const providerLabel = (provider: string) =>
  PROVIDERS.find((p) => p.id === provider)?.label || provider;

const providerDot: Record<string, string> = {
  openrouter: "bg-emerald-400",
  kilo: "bg-purple-400",
  builtin: "bg-amber-400",
};

interface ModelPickerProps {
  models: SwarmModel[];
  value: string;
  onChange: (id: string) => void;
  loading?: boolean;
  className?: string;
}

export function ModelPicker({
  models,
  value,
  onChange,
  loading,
  className,
}: ModelPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [freeOnly, setFreeOnly] = useState(false);

  const selected = models.find((m) => m.id === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (provider !== "all" && m.provider !== provider) return false;
      if (freeOnly && !m.free) return false;
      if (!q) return true;
      return (
        m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)
      );
    });
  }, [models, provider, freeOnly, query]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            "h-9 w-full justify-between gap-2 border-white/10 bg-white/5 text-left text-xs font-normal text-white/80 hover:bg-white/10 hover:text-white",
            className,
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                providerDot[selected?.provider || "builtin"],
              )}
            />
            <span className="truncate">
              {selected?.label || value || "Choose a model"}
            </span>
            {selected?.free && (
              <Badge
                variant="outline"
                className="border-emerald-500/30 px-1 py-0 text-[9px] text-emerald-300"
              >
                free
              </Badge>
            )}
          </span>
          <ChevronDown className="size-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(420px,calc(100vw-2rem))] border-white/10 bg-[#0d0d16] p-3 text-white"
      >
        <div className="relative mb-2">
          <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-white/30" />
          <Input
            autoFocus
            placeholder="Search models…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 border-white/10 bg-white/5 pl-7 text-xs text-white placeholder:text-white/30"
          />
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-1">
          {PROVIDERS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setProvider(p.id)}
              className={cn(
                "rounded-full border px-2 py-0.5 text-[10px] transition",
                provider === p.id
                  ? "border-white/30 bg-white/15 text-white"
                  : "border-white/10 text-white/50 hover:text-white/80",
              )}
            >
              {p.label}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-[10px] text-white/50">
            <Gift className="size-3" /> Free only
            <Switch
              checked={freeOnly}
              onCheckedChange={setFreeOnly}
              className="scale-75"
            />
          </label>
        </div>

        <div className="max-h-72 space-y-0.5 overflow-y-auto pr-1">
          {loading && (
            <p className="px-2 py-6 text-center text-xs text-white/40">
              Loading catalog…
            </p>
          )}
          {!loading && filtered.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-white/40">
              No models match that filter.
            </p>
          )}
          {filtered.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onChange(m.id);
                setOpen(false);
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition hover:bg-white/5",
                m.id === value && "bg-white/10",
              )}
            >
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  providerDot[m.provider] || "bg-white/40",
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs text-white/85">
                  {m.label}
                </span>
                <span className="block truncate text-[10px] text-white/35">
                  {providerLabel(m.provider)} · {m.id.replace(/^[a-z]+:/, "")}
                  {m.context ? ` · ${Math.round(m.context / 1000)}k ctx` : ""}
                </span>
              </span>
              {m.free && (
                <Badge
                  variant="outline"
                  className="border-emerald-500/30 px-1 py-0 text-[9px] text-emerald-300"
                >
                  free
                </Badge>
              )}
              {m.id === value && <Check className="size-3.5 text-emerald-400" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
