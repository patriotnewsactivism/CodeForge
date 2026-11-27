/**
 * Drop-in replacement for the `convex/react` hooks used across the app.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AuthContext } from "./auth-context";
import { backend } from "./client";

export class ConvexReactClient {
  constructor(_url?: string) {}
}

export function ConvexProvider({ children }: any) {
  return children ?? null;
}

const subscribe = (listener: () => void) => backend.subscribe(listener);
const getSnapshot = () => backend.getSnapshot();
const getServerSnapshot = () => 0;

function useChangeVersion() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

function stableKey(value: unknown): string {
  if (value === undefined) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function useQuery(ref: any, args?: any) {
  const skip = args === "skip" || !ref;
  const argsKey = useMemo(() => (skip ? "skip" : stableKey(args)), [args, skip]);
  const version = useChangeVersion();
  const [value, setValue] = useState<any>(undefined);
  const lastKey = useRef<string>("");

  useEffect(() => {
    if (skip) {
      setValue(undefined);
      return;
    }
    let cancelled = false;
    const run = async () => {
      const next = await backend.query(ref, args ?? {});
      if (cancelled) return;
      const nextKey = stableKey(next);
      setValue((previous: any) => {
        if (stableKey(previous) === nextKey) return previous;
        lastKey.current = nextKey;
        return next;
      });
    };
    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref?.__module, ref?.__name, argsKey, skip, version]);

  return skip ? undefined : value;
}

export function useMutation(ref: any) {
  return useCallback((args?: any) => backend.mutation(ref, args), [ref?.__module, ref?.__name]);
}

export function useAction(ref: any) {
  return useCallback((args?: any) => backend.action(ref, args), [ref?.__module, ref?.__name]);
}

export function useConvex() {
  return backend;
}

export function useConvexAuth() {
  const auth = useContext(AuthContext);
  return { isLoading: auth.isLoading, isAuthenticated: auth.isAuthenticated };
}

export function useAuthToken() {
  return backend.token;
}

export function usePaginatedQuery(ref: any, args?: any) {
  const results = useQuery(ref, args) as any;
  return {
    results: Array.isArray(results) ? results : [],
    status: results === undefined ? "LoadingFirstPage" : "Exhausted",
    loadMore: () => {},
    isLoading: results === undefined,
  };
}
