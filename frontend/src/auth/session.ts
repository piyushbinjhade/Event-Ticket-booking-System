export const authStorageKey = "event-ticket-booking.auth";

export type UserRole = "USER" | "ADMIN";

export type AuthenticatedUser = {
  id: string;
  email: string;
  role: UserRole;
};

export type AuthSession = {
  user: AuthenticatedUser;
  token: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isAuthSession(value: unknown): value is AuthSession {
  if (!isRecord(value) || !isRecord(value.user)) return false;

  const { id, email, role } = value.user;
  return (
    typeof value.token === "string" &&
    value.token.trim().length > 0 &&
    typeof id === "string" &&
    id.trim().length > 0 &&
    typeof email === "string" &&
    email.trim().length > 0 &&
    (role === "USER" || role === "ADMIN")
  );
}

function removeStoredSession(): void {
  try {
    window.sessionStorage.removeItem(authStorageKey);
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
}

export function readAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;

  try {
    const serialized = window.sessionStorage.getItem(authStorageKey);
    if (serialized === null) return null;

    const parsed: unknown = JSON.parse(serialized);
    if (isAuthSession(parsed)) return parsed;

    removeStoredSession();
    return null;
  } catch {
    removeStoredSession();
    return null;
  }
}

export function writeAuthSession(session: AuthSession): void {
  if (typeof window === "undefined" || !isAuthSession(session)) {
    throw new Error("A valid browser session is required.");
  }

  try {
    window.sessionStorage.setItem(authStorageKey, JSON.stringify(session));
  } catch {
    throw new Error("Unable to save your session in this browser.");
  }
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  removeStoredSession();
}
