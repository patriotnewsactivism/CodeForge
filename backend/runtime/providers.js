/**
 * Model providers for the local runtime.
 *
 * Agents used to be hard-wired to three hosted endpoints (Grok / DeepSeek /
 * Kimi). This module keeps those ids working and adds two OpenAI-compatible
 * gateways so a mission can pick from a large catalog:
 *
 *   openrouter:<model>  →  https://openrouter.ai/api/v1   (OPENROUTER_API_KEY)
 *   kilo:<model>        →  https://ai-gateway.kilo.ai/api/v1 (KILO_API_KEY)
 *
 * Model ids are prefixed with a colon because gateway model ids contain
 * slashes themselves ("deepseek/deepseek-r1:free").
 */

const DEFAULT_MODEL_ID = "deepseek-v3.2";

const openRouterBase = () =>
  process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1";
const kiloBase = () =>
  process.env.KILO_BASE_URL || "https://ai-gateway.kilo.ai/api/v1";

const LEGACY_MODELS = {
  "grok-4.1-fast": {
    label: "Grok 4.1 Fast",
    provider: "builtin",
    model: "grok-4-1-fast-reasoning",
    endpoint: () => process.env.GROK_ENDPOINT || "",
    apiKey: () => process.env.GROK_API_KEY || "",
    inputCostPer1M: 0.2,
    outputCostPer1M: 0.5,
    role: "lead",
    maxIterations: 15,
  },
  "deepseek-v3.2": {
    label: "DeepSeek V3.2",
    provider: "builtin",
    model: "DeepSeek-V3-0324",
    endpoint: () => process.env.DEEPSEEK_ENDPOINT || "",
    apiKey: () => process.env.DEEPSEEK_API_KEY || "",
    inputCostPer1M: 0.28,
    outputCostPer1M: 0.42,
    role: "coder",
    maxIterations: 20,
  },
  "kimi-k2.6": {
    label: "Kimi K2.6",
    provider: "builtin",
    model: "Kimi-K2.6",
    endpoint: () => process.env.KIMI_ENDPOINT || "",
    apiKey: () => process.env.KIMI_API_KEY || "",
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.35,
    role: "worker",
    maxIterations: 12,
  },
};

// Prices learned from the catalogs, keyed by full model id, so cost tracking
// on gateway models is accurate once the catalog has been fetched.
export const priceCache = new Map();

const priceOf = (id) => priceCache.get(id) || { input: 0, output: 0 };

export function resolveModelConfig(id) {
  const key = String(id || "").trim();

  if (LEGACY_MODELS[key]) {
    return { id: key, ...LEGACY_MODELS[key] };
  }

  if (key.startsWith("openrouter:")) {
    const model = key.slice("openrouter:".length);
    const price = priceOf(key);
    return {
      id: key,
      label: model,
      provider: "openrouter",
      model,
      endpoint: () => `${openRouterBase()}/chat/completions`,
      apiKey: () => process.env.OPENROUTER_API_KEY || "",
      inputCostPer1M: price.input,
      outputCostPer1M: price.output,
      role: "worker",
      maxIterations: 18,
    };
  }

  if (key.startsWith("kilo:")) {
    const model = key.slice("kilo:".length);
    const price = priceOf(key);
    return {
      id: key,
      label: model,
      provider: "kilo",
      model,
      endpoint: () => `${kiloBase()}/chat/completions`,
      apiKey: () => process.env.KILO_API_KEY || "",
      inputCostPer1M: price.input,
      outputCostPer1M: price.output,
      role: "worker",
      maxIterations: 18,
    };
  }

  return resolveModelConfig(DEFAULT_MODEL_ID);
}

export function providerStatus() {
  return {
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    kilo: Boolean(process.env.KILO_API_KEY),
    grok: Boolean(process.env.GROK_ENDPOINT && process.env.GROK_API_KEY),
    deepseek: Boolean(
      process.env.DEEPSEEK_ENDPOINT && process.env.DEEPSEEK_API_KEY,
    ),
    kimi: Boolean(process.env.KIMI_ENDPOINT && process.env.KIMI_API_KEY),
  };
}

// ─── Catalog ────────────────────────────────────────────────────

const PRESETS = [
  // OpenRouter free routes — used when the live catalog can't be fetched.
  { id: "openrouter:openrouter/free", model: "openrouter/free", label: "OpenRouter Free Router", provider: "openrouter", free: true, context: 0, description: "OpenRouter picks a free model for each request." },
  { id: "openrouter:deepseek/deepseek-r1:free", model: "deepseek/deepseek-r1:free", label: "DeepSeek R1 (free)", provider: "openrouter", free: true, context: 64000 },
  { id: "openrouter:meta-llama/llama-3.3-70b-instruct:free", model: "meta-llama/llama-3.3-70b-instruct:free", label: "Llama 3.3 70B (free)", provider: "openrouter", free: true, context: 128000 },
  { id: "openrouter:qwen/qwen3-coder:free", model: "qwen/qwen3-coder:free", label: "Qwen3 Coder (free)", provider: "openrouter", free: true, context: 262000 },
  // Kilo free routes.
  { id: "kilo:nvidia/nemotron-3-ultra-550b-a55b:free", model: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra (free)", provider: "kilo", free: true, context: 0 },
  { id: "kilo:minimax/minimax-m2.7", model: "minimax/minimax-m2.7", label: "MiniMax M2.7", provider: "kilo", free: true, context: 0 },
  { id: "kilo:x-ai/grok-code-fast-1", model: "x-ai/grok-code-fast-1", label: "Grok Code Fast 1", provider: "kilo", free: true, context: 0 },
  { id: "kilo:kilo-auto/efficient", model: "kilo-auto/efficient", label: "Kilo Auto Efficient", provider: "kilo", free: false, context: 0 },
];

const BUILTIN_ENTRIES = Object.entries(LEGACY_MODELS).map(([id, config]) => ({
  id,
  model: config.model,
  label: config.label,
  provider: "builtin",
  free: false,
  context: 0,
  description: "Hosted endpoint from env, or the offline model when unset.",
}));

const num = (value) => {
  const n = Number.parseFloat(String(value ?? ""));
  return Number.isFinite(n) ? n : 0;
};

function normalize(row, provider) {
  const model = String(row.id || row.model || "").trim();
  if (!model) return null;
  const pricing = row.pricing || {};
  // OpenRouter reports per-token USD strings; Kilo may report the same shape.
  const inputPerM = num(pricing.prompt ?? pricing.input) * 1_000_000;
  const outputPerM = num(pricing.completion ?? pricing.output) * 1_000_000;
  const free =
    /:free$|-free$/.test(model) ||
    row.is_free === true ||
    (inputPerM === 0 && outputPerM === 0 && Boolean(row.pricing));
  const id = `${provider}:${model}`;
  priceCache.set(id, { input: inputPerM, output: outputPerM });
  return {
    id,
    model,
    label: row.name || model,
    provider,
    free,
    context: Number(row.context_length || row.context || 0),
    description: row.description ? String(row.description).slice(0, 220) : "",
    inputCostPer1M: inputPerM,
    outputCostPer1M: outputPerM,
  };
}

async function getJson(url, headers) {
  const resp = await fetch(url, { headers });
  if (!resp.ok) throw new Error(`${url} → ${resp.status}`);
  return resp.json();
}

async function fetchOpenRouter() {
  try {
    const headers = { "Content-Type": "application/json" };
    if (process.env.OPENROUTER_API_KEY) {
      headers.Authorization = `Bearer ${process.env.OPENROUTER_API_KEY}`;
    }
    const payload = await getJson(`${openRouterBase()}/models`, headers);
    const rows = payload?.data || payload?.models || [];
    return rows.map((row) => normalize(row, "openrouter")).filter(Boolean);
  } catch {
    return [];
  }
}

async function fetchKilo() {
  if (!process.env.KILO_API_KEY) return [];
  try {
    const payload = await getJson(`${kiloBase()}/models`, {
      Authorization: `Bearer ${process.env.KILO_API_KEY}`,
      "Content-Type": "application/json",
    });
    const rows = payload?.data || payload?.models || (Array.isArray(payload) ? payload : []);
    return rows.map((row) => normalize(row, "kilo")).filter(Boolean);
  } catch {
    return [];
  }
}

let cache = { at: 0, models: [] };

export async function fetchCatalog({ force = false } = {}) {
  if (!force && cache.models.length && Date.now() - cache.at < 10 * 60 * 1000) {
    return cache.models;
  }

  const [openrouter, kilo] = await Promise.all([
    fetchOpenRouter(),
    fetchKilo(),
  ]);

  const seen = new Set();
  const models = [];
  const add = (entry) => {
    if (!entry || seen.has(entry.id)) return;
    seen.add(entry.id);
    models.push(entry);
  };

  // Live catalog first, then presets that the gateway didn't report (free
  // routes are often missing from /models), then the built-in endpoints.
  openrouter.forEach(add);
  kilo.forEach(add);
  PRESETS.forEach(add);
  BUILTIN_ENTRIES.forEach(add);

  models.sort((a, b) => {
    if (a.free !== b.free) return a.free ? -1 : 1;
    if (a.provider !== b.provider) return a.provider.localeCompare(b.provider);
    return a.label.localeCompare(b.label);
  });

  cache = { at: Date.now(), models };
  return models;
}

export { DEFAULT_MODEL_ID };
