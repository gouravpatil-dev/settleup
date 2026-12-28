export const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000/api";

export class ApiError extends Error {
  public readonly status: number;
  public readonly details?: Record<string, string[]>;

  constructor(message: string, status: number, details?: Record<string, string[]>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

/**
 * Thin fetch wrapper: prefixes the API base URL, parses JSON, and
 * turns non-2xx responses into a typed ApiError so components can
 * distinguish "request failed" from "network unreachable".
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { headers, ...rest } = init;

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      credentials: "include",
      ...rest,
      // Merge (rather than let `init.headers` silently replace) so callers
      // can add headers without losing the JSON content type.
      headers: {
        ...(rest.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    });
  } catch {
    // fetch() only rejects on network failure (server down, offline, CORS).
    throw new ApiError(
      "Can't reach the SettleUp server. Check your connection and that the server is running.",
      0
    );
  }

  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    let details: Record<string, string[]> | undefined;
    try {
      const body = await res.json();
      if (body?.error?.message) message = body.error.message;
      if (body?.error?.details && typeof body.error.details === "object") {
        details = body.error.details;
      }
    } catch {
      // response had no JSON body; keep the generic message
    }
    // 503 is the server saying a feature is switched off, in its own words.
    if (res.status >= 500 && res.status !== 503) {
      message = "Something went wrong on our side. Please try again in a moment.";
    }
    throw new ApiError(message, res.status, details);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/**
 * Like apiFetch, for endpoints that return a file (a receipt, a CSV)
 * rather than JSON. Errors still come back as JSON and become ApiError.
 */
export async function apiFetchBlob(path: string): Promise<{ blob: Blob; filename: string | null }> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, { credentials: "include" });
  } catch {
    throw new ApiError(
      "Can't reach the SettleUp server. Check your connection and that the server is running.",
      0
    );
  }
  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error?.message) message = body.error.message;
    } catch {
      // no JSON body
    }
    if (res.status >= 500) message = "Something went wrong on our side. Please try again in a moment.";
    throw new ApiError(message, res.status);
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? null;
  return { blob: await res.blob(), filename };
}

/** Turns anything thrown into a message that's safe to show a user. */
export function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  return fallback;
}

export interface HealthResponse {
  status: string;
  timestamp: string;
}

export function getHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/health");
}
