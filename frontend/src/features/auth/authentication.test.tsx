import { MemoryRouter, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

const authStorageKey = "event-ticket-booking.auth";
const userProfile = {
  id: "user-123",
  email: "member@example.com",
  role: "USER",
};

function CurrentPath() {
  const location = useLocation();
  return <output data-testid="current-path">{location.pathname}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouterWithInitialPath path={path}>
      <App />
      <CurrentPath />
    </MemoryRouterWithInitialPath>,
  );
}

function MemoryRouterWithInitialPath({
  children,
  path,
}: {
  children: ReactNode;
  path: string;
}) {
  return <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>;
}

function setAuthenticatedSession(role: "USER" | "ADMIN") {
  sessionStorage.setItem(
    authStorageKey,
    JSON.stringify({
      token: "test-token",
      user: { ...userProfile, role },
    }),
  );
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

describe("frontend authentication", () => {
  it("renders the registration form with accessible fields", () => {
    renderAt("/register");

    expect(screen.getByRole("heading", { name: /create account/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /email/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: /create account/i })).toBeInTheDocument();
  });

  it("requires valid registration fields and enforces the backend password minimum", async () => {
    const user = userEvent.setup();
    renderAt("/register");

    const email = screen.getByRole("textbox", { name: /email/i });
    const password = screen.getByLabelText(/password/i);
    expect(email).toHaveAttribute("required");
    expect(email).toHaveAttribute("type", "email");
    expect(password).toHaveAttribute("required");
    expect(password).toHaveAttribute("minlength", "8");

    await user.type(email, "not-an-email");
    await user.type(password, "short");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(email).toBeInvalid();
    expect(password).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("submits valid registration data to the backend and handles its { user, token } response", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      jsonResponse({ user: userProfile, token: "issued-registration-token" }, 201),
    );
    renderAt("/register");

    await user.type(screen.getByRole("textbox", { name: /email/i }), userProfile.email);
    await user.type(screen.getByLabelText(/password/i), "strong-pass-1");
    await user.click(screen.getByRole("button", { name: /create account/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/auth\/register$/),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email: userProfile.email, password: "strong-pass-1" }),
        }),
      );
    });
    expect(sessionStorage.getItem(authStorageKey)).toContain("issued-registration-token");
    await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/events"));
  });

  it("renders the login form with accessible fields", () => {
    renderAt("/login");

    expect(screen.getByRole("heading", { name: /sign in/i })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /email/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it("rejects invalid login input without sending a request", async () => {
    const user = userEvent.setup();
    renderAt("/login");

    const email = screen.getByRole("textbox", { name: /email/i });
    const password = screen.getByLabelText(/password/i);
    await user.type(email, "invalid-email");
    await user.type(password, "x");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(email).toBeInvalid();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("handles a successful backend login response and establishes an authenticated session", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      jsonResponse({ user: userProfile, token: "issued-login-token" }, 200),
    );
    renderAt("/login");

    await user.type(screen.getByRole("textbox", { name: /email/i }), userProfile.email);
    await user.type(screen.getByLabelText(/password/i), "existing-pass");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/auth\/login$/),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ email: userProfile.email, password: "existing-pass" }),
        }),
      );
    });
    expect(sessionStorage.getItem(authStorageKey)).toContain("issued-login-token");
    await waitFor(() => expect(screen.getByTestId("current-path")).toHaveTextContent("/events"));
  });

  it("shows the backend authentication error message", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      jsonResponse(
        { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
        401,
      ),
    );
    renderAt("/login");

    await user.type(screen.getByRole("textbox", { name: /email/i }), userProfile.email);
    await user.type(screen.getByLabelText(/password/i), "wrong-password");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
    expect(sessionStorage.getItem(authStorageKey)).toBeNull();
  });

  it("redirects unauthenticated visitors away from protected routes", () => {
    renderAt("/my-bookings");

    expect(screen.getByTestId("current-path")).toHaveTextContent("/login");
  });

  it("denies a USER access to the admin event route", () => {
    setAuthenticatedSession("USER");
    renderAt("/admin/events");

    expect(screen.getByTestId("current-path")).not.toHaveTextContent("/admin/events");
    expect(screen.queryByRole("heading", { name: /admin event management/i })).not.toBeInTheDocument();
  });

  it("allows an ADMIN to reach the admin event route", () => {
    setAuthenticatedSession("ADMIN");
    renderAt("/admin/events");

    expect(screen.getByRole("heading", { name: /admin event management/i })).toBeInTheDocument();
  });

  it("logs out, clears the session and returns to the login route", async () => {
    const user = userEvent.setup();
    setAuthenticatedSession("USER");
    renderAt("/events");

    await user.click(screen.getByRole("button", { name: /log out/i }));

    expect(sessionStorage.getItem(authStorageKey)).toBeNull();
    expect(screen.getByTestId("current-path")).toHaveTextContent("/login");
  });
});
