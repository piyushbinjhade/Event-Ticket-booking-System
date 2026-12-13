import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { loginRequest, registerRequest } from "../api/auth";
import { unauthorizedEventName } from "../api/http";
import {
  clearAuthSession,
  readAuthSession,
  writeAuthSession,
  type AuthenticatedUser,
  type AuthSession,
} from "./session";

type Credentials = { email: string; password: string };

type AuthContextValue = {
  user: AuthenticatedUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login(credentials: Credentials): Promise<void>;
  loginAsAdmin(credentials: Credentials): Promise<boolean>;
  register(credentials: Credentials): Promise<void>;
  logout(): void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => readAuthSession());

  const establishSession = useCallback((nextSession: AuthSession) => {
    writeAuthSession(nextSession);
    setSession(nextSession);
  }, []);

  const login = useCallback(async ({ email, password }: Credentials) => {
    const nextSession = await loginRequest(email, password);
    establishSession(nextSession);
  }, [establishSession]);

  const loginAsAdmin = useCallback(async ({ email, password }: Credentials) => {
    clearAuthSession();
    setSession(null);

    const nextSession = await loginRequest(email, password);
    if (nextSession.user.role !== "ADMIN") {
      return false;
    }

    establishSession(nextSession);
    return true;
  }, [establishSession]);

  const register = useCallback(async ({ email, password }: Credentials) => {
    const nextSession = await registerRequest(email, password);
    establishSession(nextSession);
  }, [establishSession]);

  const logout = useCallback(() => {
    clearAuthSession();
    setSession(null);
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => logout();
    window.addEventListener(unauthorizedEventName, handleUnauthorized);
    return () => window.removeEventListener(unauthorizedEventName, handleUnauthorized);
  }, [logout]);

  const value = useMemo<AuthContextValue>(() => ({
    user: session?.user ?? null,
    token: session?.token ?? null,
    isAuthenticated: session !== null,
    login,
    loginAsAdmin,
    register,
    logout,
  }), [session, login, loginAsAdmin, register, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside an AuthProvider.");
  return context;
}
