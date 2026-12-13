import { Link, Navigate, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function AuthenticatedLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80">
        <nav className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6" aria-label="Main navigation">
          <Link className="font-semibold tracking-tight text-cyan-300" to="/events">Event Ticket Booking</Link>
          <div className="flex items-center gap-4 text-sm">
            <Link className="text-slate-300 hover:text-white" to="/events">Events</Link>
            <Link className="text-slate-300 hover:text-white" to="/my-bookings">My bookings</Link>
            {user?.role === "ADMIN" && <Link className="text-slate-300 hover:text-white" to="/admin/events">Admin</Link>}
            <button className="rounded-md border border-slate-700 px-3 py-2 hover:border-slate-500" onClick={handleLogout} type="button">
              Log out
            </button>
          </div>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}

export function SignedInPlaceholder() {
  const { user } = useAuth();
  return (
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold">You’re signed in</h1>
      <p className="mt-2 text-slate-400">Welcome, {user?.email}.</p>
    </main>
  );
}

export function BookingsPlaceholder() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold">My bookings</h1>
      <p className="mt-2 text-slate-400">Booking details will appear here.</p>
    </main>
  );
}

export function AdminPlaceholder() {
  const { user } = useAuth();
  if (user?.role !== "ADMIN") return <Navigate to="/events" replace />;
  return (
    <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold">Admin event management</h1>
      <p className="mt-2 text-slate-400">Event management tools are not part of the authentication phase.</p>
    </main>
  );
}
