/**
 * Deliberately API-neutral types for the future mobile authentication contract.
 * No token format, endpoint, or role-to-screen mapping is assumed here.
 */
export type SessionStatus =
  | "initializing"
  | "signed_out"
  | "authenticated"
  | "session_expired"
  | "connection_unavailable";

export type VerifiedMobileSession = {
  userId: string;
  salonId: string;
  displayName?: string;
  roles: readonly string[];
  permissions: readonly string[];
  expiresAt: string;
};

export type MobileLoginCredentials = {
  email: string;
  password: string;
  deviceLabel?: string;
};

export type SessionRestoreResult =
  | { status: "signed_out" }
  | { status: "session_expired" }
  | { status: "connection_unavailable" }
  | { status: "authenticated"; session: VerifiedMobileSession };

/** Future implementation boundary. It must verify a saved session with the server. */
export interface MobileSessionGateway {
  restoreVerifiedSession(): Promise<SessionRestoreResult>;
  login(credentials: MobileLoginCredentials): Promise<VerifiedMobileSession>;
  logout(): Promise<void>;
}
