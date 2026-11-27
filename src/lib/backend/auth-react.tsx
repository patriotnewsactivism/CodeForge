/**
 * Drop-in replacement for `@convex-dev/auth/react`.
 */
import { useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AuthContext } from "./auth-context";
import { backend } from "./client";

const subscribeAuth = (listener: () => void) => backend.subscribe(listener);
const getAuthSnapshot = () => backend.getAuthSnapshot();
const getServerSnapshot = () => 0;

export function ConvexAuthProvider({ client: _client, children }: any) {
  const authVersion = useSyncExternalStore(subscribeAuth, getAuthSnapshot, getServerSnapshot);
  const [state, setState] = useState<{ isLoading: boolean; isAuthenticated: boolean; user: any }>({
    isLoading: true,
    isAuthenticated: false,
    user: null,
  });

  useEffect(() => {
    let cancelled = false;
    if (!backend.token) {
      setState({ isLoading: false, isAuthenticated: false, user: null });
      return;
    }
    setState((previous) => ({ ...previous, isLoading: true }));
    backend
      .me()
      .then((user) => {
        if (cancelled) return;
        setState({ isLoading: false, isAuthenticated: Boolean(user), user });
      })
      .catch(() => {
        if (!cancelled) setState({ isLoading: false, isAuthenticated: false, user: null });
      });
    return () => {
      cancelled = true;
    };
  }, [authVersion]);

  const signIn = useCallback(async (_provider: string, params: FormData) => {
    const flow = String(params.get("flow") || "signIn");
    const email = String(params.get("email") || "").trim();
    const password = String(params.get("password") || "");

    if (flow === "reset" || flow === "reset-verification") {
      throw new Error("Password reset needs email delivery, which is not configured.");
    }
    if (flow === "signUp") {
      await backend.signUp({ email, password, name: String(params.get("name") || "") || undefined });
      return;
    }
    await backend.signIn({ email, password });
  }, []);

  const signOut = useCallback(async () => {
    await backend.signOut();
  }, []);

  const value = useMemo(() => ({ ...state, signIn, signOut }), [state, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthActions() {
  const { signIn, signOut } = useContext(AuthContext);
  return { signIn, signOut };
}

export function useConvexAuth() {
  const auth = useContext(AuthContext);
  return { isLoading: auth.isLoading, isAuthenticated: auth.isAuthenticated };
}

export function useAuthToken() {
  return backend.token;
}

export function AuthLoading({ children }: any) {
  return useContext(AuthContext).isLoading ? children : null;
}

export function Authenticated({ children }: any) {
  const { isLoading, isAuthenticated } = useContext(AuthContext);
  return !isLoading && isAuthenticated ? children : null;
}

export function Unauthenticated({ children }: any) {
  const { isLoading, isAuthenticated } = useContext(AuthContext);
  return !isLoading && !isAuthenticated ? children : null;
}
