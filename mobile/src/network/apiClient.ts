import { assertSecureMobileApiUrl } from "@/src/config/env";

export class ApiClientError extends Error {
  constructor(message: string, public readonly status?: number, public readonly isConnectionError = false) {
    super(message);
    this.name = "ApiClientError";
  }
}

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  accessToken?: string;
};

/**
 * Typed transport only. No protected salon endpoint is called in Sprint 1.
 * Future authentication must provide a reviewed credential strategy here.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let apiUrl: string;
  try {
    apiUrl = assertSecureMobileApiUrl();
  } catch (error) {
    throw new ApiClientError(error instanceof Error ? error.message : "Mobile API URL is not configured.");
  }

  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {}),
        ...options.headers
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
  } catch {
    throw new ApiClientError("Unable to reach the mobile service.", undefined, true);
  }

  if (!response.ok) {
    let message = "The server could not complete this request.";
    try {
      const body = await response.json() as { error?: unknown };
      if (typeof body.error === "string") message = body.error;
    } catch {
      // A non-JSON response must not change the public error boundary.
    }
    throw new ApiClientError(message, response.status);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
