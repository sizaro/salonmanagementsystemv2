import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { MobileLoginCredentials, SessionRestoreResult, SessionStatus, VerifiedMobileSession } from "@/src/auth/types";
import { mobileSessionGateway } from "@/src/auth/sessionGateway";

export type { SessionStatus } from "@/src/auth/types";

type SessionContextValue = {
  status: SessionStatus;
  session: VerifiedMobileSession | null;
  signIn(credentials: MobileLoginCredentials): Promise<void>;
  signOut(): Promise<void>;
  refresh(): Promise<SessionRestoreResult>;
};

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export function SessionProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<SessionStatus>("initializing");
  const [session, setSession] = useState<VerifiedMobileSession | null>(null);

  useEffect(() => {
    let active = true;

    void mobileSessionGateway.restoreVerifiedSession()
      .then((result) => {
        if (!active) return;
        setStatus(result.status);
        setSession(result.status === "authenticated" ? result.session : null);
      })
      .catch(() => {
        if (active) {
          setStatus("connection_unavailable");
          setSession(null);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const result = await mobileSessionGateway.restoreVerifiedSession();
    setStatus(result.status);
    setSession(result.status === "authenticated" ? result.session : null);
    return result;
  }, []);

  const signIn = useCallback(async (credentials: MobileLoginCredentials) => {
    const verified = await mobileSessionGateway.login(credentials);
    setSession(verified);
    setStatus("authenticated");
  }, []);

  const signOut = useCallback(async () => {
    try {
      await mobileSessionGateway.logout();
    } catch {
      // Local credential removal in the gateway is guaranteed in its finally
      // block. A temporary network failure must not keep this device signed in.
    } finally {
      setSession(null);
      setStatus("signed_out");
    }
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({ status, session, signIn, signOut, refresh }),
    [refresh, session, signIn, signOut, status],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used within SessionProvider");
  return context;
}
