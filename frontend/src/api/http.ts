const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
const apiBaseUrl = (configuredApiBaseUrl || "http://localhost:3000").replace(/\/+$/, "");

export const unauthorizedEventName = "event-ticket-booking:unauthorized";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type ApiRequestOptions = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  token?: string;
  query?: Record<string, string | number | undefined>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function backendError(payload: unknown, status: number): ApiError {
  if (isRecord(payload) && isRecord(payload.error)) {
    const { code, message } = payload.error;
    if (typeof code === "string" && typeof message === "string") {
      return new ApiError(message, code, status);
    }
  }

  return new ApiError("The request could not be completed.", "REQUEST_FAILED", status);
}

const responsePayloads = new WeakMap<Response, Promise<unknown>>();

function responsePayload(response: Response): Promise<unknown> {
  const cached = responsePayloads.get(response);
  if (cached) return cached;
  const payload = response.json().catch(() => null);
  responsePayloads.set(response, payload);
  return payload;
}

export async function requestJson(
  path: string,
  options: ApiRequestOptions = {},
): Promise<unknown> {
  const { method = "GET", body, token, query } = options;
  const headers = new Headers();
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const url = new URL(`${apiBaseUrl}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(
      "Unable to reach the server. Check your connection and try again.",
      "NETWORK_ERROR",
      0,
    );
  }

  const payload = await responsePayload(response);

  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event(unauthorizedEventName));
    }
    throw backendError(payload, response.status);
  }

  return payload;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Something went wrong. Please try again.";
}
