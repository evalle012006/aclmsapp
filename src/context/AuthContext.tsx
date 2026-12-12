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
import { getMeta, OfflineUnavailable, setMeta, wipeOfflineData } from "@/offline/db";
import { unsentCount } from "@/offline/outbox";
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
      // One staff per device (Donie): another user may not sign in over unsent offline saves.
      const owner = await offlineOwner();
      if (owner && owner !== newUser._id) {
        if ((await unsentCount(owner).catch(() => 0)) > 0) {
          throw new Error("This phone has unsent offline entries from another staff member. They must sign in and send them first.");
        }
        await wipeOfflineData().catch(() => undefined);
      }
      await setMeta("owner", newUser._id).catch(() => undefined);
      queryClient.clear();
      await setToken(token);
      if (refreshToken) await setRefreshToken(refreshToken);
      await setStoredUser(JSON.stringify(newUser));
      justSignedInRef.current = true;
      setUser(newUser);
    },
    [queryClient]
  );

  // Blocked while offline entries are unsent; after that, logout wipes the downloaded data.
  const signOut = useCallback(async () => {
    if (user && (await unsentCount(user._id).catch(() => 0)) > 0) {
      throw new UnsentOfflineData();
    }
    await wipeOfflineData().catch(() => undefined);
    await logoutRequest(await getRefreshToken());
    await clearToken();
    justSignedInRef.current = false;
    setUser(null);
    queryClient.clear();
  }, [queryClient, user]);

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

export class UnsentOfflineData extends Error {
  constructor() {
    super("You have offline entries that have not been sent yet. Get signal and send them before signing out.");
  }
}

async function offlineOwner(): Promise<string | null> {
  try {
    return await getMeta("owner");
  } catch (e) {
    if (e instanceof OfflineUnavailable) return null;
    return null;
  }
}
