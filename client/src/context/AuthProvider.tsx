import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getCurrentUser, loginUser, logoutUser, registerUser } from "../services/auth";
import { ApiError } from "../services/api";
import { AuthContext } from "./authContext";
import type { User } from "../types";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getCurrentUser()
      .then((res) => setUser(res.user))
      .catch((err) => {
        // A 401 here just means "not logged in yet", not an error to surface.
        if (!(err instanceof ApiError && err.status === 401)) {
          console.error("Failed to resolve session:", err);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await loginUser({ email, password });
    setUser(res.user);
  }, []);

  const register = useCallback(async (email: string, name: string, password: string) => {
    const res = await registerUser({ email, name, password });
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } finally {
      // Even if the server call fails (e.g. it's unreachable), the user
      // asked to be logged out of this tab, so honour that locally.
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout }),
    [user, loading, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
