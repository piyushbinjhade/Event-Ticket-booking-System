import { requestJson } from "./http";
import { isAuthSession, type AuthSession } from "../auth/session";

function parseAuthResponse(value: unknown): AuthSession {
  if (!isAuthSession(value)) {
    throw new Error("The server returned an invalid authentication response.");
  }

  return value;
}

export async function registerRequest(email: string, password: string): Promise<AuthSession> {
  const response = await requestJson("/api/auth/register", {
    method: "POST",
    body: { email: email.trim(), password },
  });
  return parseAuthResponse(response);
}

export async function loginRequest(email: string, password: string): Promise<AuthSession> {
  const response = await requestJson("/api/auth/login", {
    method: "POST",
    body: { email: email.trim(), password },
  });
  return parseAuthResponse(response);
}
