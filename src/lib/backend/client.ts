/**
 * Browser client for the local CodeForge backend (replaces the Convex client).
 * Queries are re-run whenever the backend reports a change over SSE.
 */
export type FunctionRef = { __module: string; __name: string };

const TOKEN_KEY = "codeforge.session";

function refPath(ref: any): string {
  if (!ref || !ref.__module || !ref.__name) {
    throw new Error("Invalid function reference");
  }
  return `${ref.__module}.${ref.__name}`;
}

class BackendClient {
  token: string | null = null;

  private listeners = new Set<() => void>();
  private eventSource: EventSource | null = null;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  private changeVersion = 0;
  private authVersion = 0;
  private warned = new Set<string>();

  constructor() {
    if (typeof localStorage !== "undefined") {
      this.token = localStorage.getItem(TOKEN_KEY);
    }
  }

  // ── subscriptions (useSyncExternalStore) ────────────────────
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    this.connectEvents();
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.changeVersion;

  getAuthSnapshot = () => this.authVersion;

  private notify() {
    for (const listener of this.listeners) listener();
  }

  private scheduleNotify() {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.changeVersion += 1;
      this.notify();
    }, 50);
  }

  private connectEvents() {
    if (this.eventSource || typeof EventSource === "undefined") return;
    try {
      this.eventSource = new EventSource("/api/events");
      this.eventSource.addEventListener("change", () => this.scheduleNotify());
      this.eventSource.onerror = () => {
        // EventSource reconnects on its own; fall back to polling if it closed.
        if (this.eventSource?.readyState === EventSource.CLOSED) {
          this.eventSource = null;
          setTimeout(() => this.connectEvents(), 2000);
        }
      };
    } catch {
      this.eventSource = null;
    }
  }

  // ── session ────────────────────────────────────────────────
  setToken(token: string | null) {
    this.token = token;
    if (typeof localStorage !== "undefined") {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    }
    this.authVersion += 1;
    this.changeVersion += 1;
    this.notify();
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  private async request(kind: "query" | "mutation" | "action", ref: any, args: any) {
    const response = await fetch(`/api/${kind}`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ path: refPath(ref), args: args ?? {} }),
    });
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const message = payload?.error || `Request failed (${response.status})`;
      throw new Error(message);
    }
    return payload?.result ?? null;
  }

  async query(ref: any, args?: any) {
    const path = refPath(ref);
    try {
      return await this.request("query", ref, args);
    } catch (error: any) {
      const key = `${path}:${error?.message}`;
      if (!this.warned.has(key)) {
        this.warned.add(key);
        console.warn(`[backend] query ${path} failed: ${error?.message}`);
      }
      return undefined;
    }
  }

  mutation(ref: any, args?: any) {
    return this.request("mutation", ref, args);
  }

  action(ref: any, args?: any) {
    return this.request("action", ref, args);
  }

  // ── auth ───────────────────────────────────────────────────
  async me(): Promise<any> {
    const response = await fetch("/api/auth/me", { headers: this.headers() });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.user ?? null;
  }

  async signIn(credentials: { email: string; password: string }) {
    return this.authRequest("signIn", credentials);
  }

  async signUp(credentials: { email: string; password: string; name?: string }) {
    return this.authRequest("signUp", credentials);
  }

  async signOut() {
    try {
      await fetch("/api/auth/signOut", { method: "POST", headers: this.headers() });
    } finally {
      this.setToken(null);
    }
  }

  private async authRequest(action: "signIn" | "signUp", body: Record<string, unknown>) {
    const response = await fetch(`/api/auth/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || "Authentication failed");
    this.setToken(payload.token);
    return payload;
  }
}

export const backend = new BackendClient();
export const client = backend;
