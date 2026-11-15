import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import { ApiClientError, request } from "@/src/network/apiClient";
import {
  MobileLoginCredentials,
  MobileSessionGateway,
  SessionRestoreResult,
  VerifiedMobileSession,
} from "@/src/auth/types";

const ACCESS_TOKEN_KEY = "salehish.mobile.access-token.v1";

type LoginResponse = {
  accessToken: string;
  session: VerifiedMobileSession;
};

type MeResponse = { session: VerifiedMobileSession };

async function getStoredToken() {
  return SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
}

async function clearStoredToken() {
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
}

function sessionRestoreFailure(error: unknown): SessionRestoreResult {
  if (error instanceof ApiClientError && error.status === 401) return { status: "session_expired" };
  return { status: "connection_unavailable" };
}

class ExpoSecureSessionGateway implements MobileSessionGateway {
  async restoreVerifiedSession(): Promise<SessionRestoreResult> {
    const accessToken = await getStoredToken();
    if (!accessToken) return { status: "signed_out" };

    try {
      const response = await request<MeResponse>("/api/mobile/v1/auth/me", { accessToken });
      return { status: "authenticated", session: response.session };
    } catch (error) {
      const result = sessionRestoreFailure(error);
      if (result.status === "session_expired") await clearStoredToken();
      return result;
    }
  }

  async login(credentials: MobileLoginCredentials): Promise<VerifiedMobileSession> {
    const response = await request<LoginResponse>("/api/mobile/v1/auth/login", {
      method: "POST",
      body: {
        email: credentials.email.trim().toLowerCase(),
        password: credentials.password,
        deviceLabel: credentials.deviceLabel || `${Platform.OS} mobile app`,
      },
    });

    // The opaque credential is never placed in React state or AsyncStorage.
    await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, response.accessToken, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    return response.session;
  }

  async logout(): Promise<void> {
    const accessToken = await getStoredToken();
    try {
      if (accessToken) {
        await request<void>("/api/mobile/v1/auth/logout", { method: "POST", accessToken });
      }
    } finally {
      await clearStoredToken();
    }
  }
}

export const mobileSessionGateway = new ExpoSecureSessionGateway();

export async function authenticatedMobileRequest<T>(path: string, options: Omit<Parameters<typeof request<T>>[1], "accessToken"> = {}) {
  const accessToken = await getStoredToken();
  if (!accessToken) throw new ApiClientError("Mobile session is invalid or expired.", 401);
  return request<T>(path, { ...options, accessToken });
}
