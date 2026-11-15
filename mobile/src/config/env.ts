import Constants from "expo-constants";

type ExpoExtra = {
  apiUrl?: string | null;
};

const extra = (Constants.expoConfig?.extra ?? {}) as ExpoExtra;

export const environment = {
  apiUrl: extra.apiUrl?.replace(/\/$/, "") ?? null
} as const;

export function assertSecureMobileApiUrl() {
  if (!environment.apiUrl) throw new Error("Mobile API URL is not configured.");
  if (!environment.apiUrl.startsWith("https://")) {
    throw new Error("Mobile API must use an HTTPS URL.");
  }
  return environment.apiUrl;
}
