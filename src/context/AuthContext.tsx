import { onUnauthorized } from "@/services/api";
import { logout as logoutRequest } from "@/services/auth-service";
import {
  clearToken,
  getRefreshToken,
  getStoredUser,
  getToken,
  setRefreshToken,
  setStoredUser,
  setToken,
} from "@/services/auth-storage";
import type { StaffUser } from "@/types/api";
import { useQueryClient } from "@tanstack/react-query";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

interface AuthState {
  isLoading: boolean;
  isSignedIn: boolean;
  user: StaffUser | null;
  signIn: (token: string, refreshToken: string | null, user: StaffUser) => Promise<void>;
  signOut: () => Promise<void>;
  // True right after signIn(), so the biometric lock does not ask again straight away.
  justSignedIn: boolean;
  consumeJustSignedIn: () => void;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<StaffUser | null>(null);
  const queryClient = useQueryClient();
  const justSignedInRef = useRef(false);

  useEffect(() => {
    (async () => {
      const [token, storedUser] = await Promise.all([getToken(), getStoredUser()]);
      if (token && storedUser) {
        try {
          setUser(JSON.parse(storedUser));
        } catch {
          await clearToken();
        }
      }
      setIsLoading(false);
    })();
  }, []);

  // api.ts calls this when the session can't be renewed.
  useEffect(() => {
    onUnauthorized(() => {
      setUser(null);
      queryClient.clear();
    });
  }, [queryClient]);

  const signIn = useCallback(
    async (token: string, refreshToken: string | null, newUser: StaffUser) => {
      // React Query keys aren't scoped per user, so clear on every sign-in.
      queryClient.clear();
      await setToken(token);
      if (refreshToken) await setRefreshToken(refreshToken);
      await setStoredUser(JSON.stringify(newUser));
      justSignedInRef.current = true;
      setUser(newUser);
    },
    [queryClient]
  );

  const signOut = useCallback(async () => {
    await logoutRequest(await getRefreshToken());
    await clearToken();
    justSignedInRef.current = false;
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const consumeJustSignedIn = useCallback(() => {
    justSignedInRef.current = false;
  }, []);

  return (
    <AuthContext.Provider value={{
        isLoading,
        isSignedIn: !!user,
        user,
        signIn,
        signOut,
        justSignedIn: justSignedInRef.current,
        consumeJustSignedIn,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
