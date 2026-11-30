import { createContext, useContext } from "react";

export type AuthState = {
  isLoading: boolean;
  isAuthenticated: boolean;
  user: any;
  signIn: (provider: string, params: FormData) => Promise<void>;
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<AuthState>({
  isLoading: false,
  isAuthenticated: false,
  user: null,
  signIn: async () => {},
  signOut: async () => {},
});

export const useAuth = () => useContext(AuthContext);
