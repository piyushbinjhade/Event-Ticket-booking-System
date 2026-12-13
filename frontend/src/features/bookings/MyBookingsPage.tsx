import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { cancelBooking, getMyBookings } from "../../api/bookings";
import { getUpcomingEvents } from "../../api/events";
import { getErrorMessage } from "../../api/http";
import { formatDateTime, formatPaise } from "../../components/formatters";
import type { Booking } from "../../types/booking";

function BookingCard({
  booking,
  pending,
  onCancel,
}: {
  booking: Booking;
  pending: boolean;
  onCancel(booking: Booking): void;
}) {
  const eventStarted = new Date(booking.event.startsAt).getTime() <= Date.now();
  const canCancel = booking.status === "CONFIRMED" && !eventStarted;

  return (
    <article aria-label={booking.event.name} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">{booking.event.name}</h2>
          <p className="mt-1 text-slate-300">{booking.event.venue}</p>
          <time className="mt-1 block text-sm text-slate-400" dateTime={booking.event.startsAt}>{formatDateTime(booking.event.startsAt)}</time>
        </div>
        <span className={booking.status === "CONFIRMED"
          ? "rounded-full bg-emerald-950 px-3 py-1 text-sm font-semibold text-emerald-300"
          : "rounded-full bg-slate-800 px-3 py-1 text-sm font-semibold text-slate-300"}
        >{booking.status}</span>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="text-slate-400">Tickets</dt><dd className="mt-1 text-white">{booking.tickets} tickets</dd></div>
        <div><dt className="text-slate-400">Price at booking</dt><dd className="mt-1 text-white">{formatPaise(booking.ticketPricePaise)}</dd></div>
        <div><dt className="text-slate-400">Total</dt><dd className="mt-1 font-semibold text-white">{formatPaise(booking.totalPricePaise)}</dd></div>
        <div><dt className="text-slate-400">Booked on</dt><dd className="mt-1 text-white"><time dateTime={booking.bookedAt}>{formatDateTime(booking.bookedAt)}</time></dd></div>
      </dl>

      {eventStarted && booking.status === "CONFIRMED" && <p className="mt-4 text-sm text-slate-400">Cancellation is unavailable after the event starts.</p>}
      {canCancel && (
        <button
          className="mt-5 rounded-lg border border-rose-800 px-4 py-2 font-medium text-rose-200 hover:bg-rose-950 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending}
          onClick={() => onCancel(booking)}
          type="button"
        >{pending ? "Cancelling…" : "Cancel booking"}</button>
      )}
    </article>
  );
}

export function MyBookingsPage() {
  const { token } = useAuth();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingBookingId, setPendingBookingId] = useState<string | null>(null);

  const loadBookings = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const result = await getMyBookings(token);
      setBookings(result.bookings);
    } catch (caught) {
      setBookings([]);
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  async function handleCancel(booking: Booking) {
    if (!token || !window.confirm(`Cancel your booking for ${booking.event.name}?`)) return;
    setPendingBookingId(booking.id);
    setError(null);
    setMessage(null);
    try {
      await cancelBooking(token, booking.id);
      setMessage("Booking cancelled.");
      const [, eventsRefresh] = await Promise.allSettled([
        loadBookings(),
        getUpcomingEvents(token),
      ]);
      if (eventsRefresh.status === "rejected") setError(getErrorMessage(eventsRefresh.reason));
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setPendingBookingId(null);
    }
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">Your ticket history</p>
        <h1 className="mt-2 text-3xl font-bold text-white">My bookings</h1>
      </div>

      {message && <p className="rounded-xl border border-emerald-900 bg-emerald-950/50 p-4 text-emerald-200" role="status">{message}</p>}
      {error && <p className="rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200" role="alert">{error}</p>}
      {loading && <p className="py-4 text-slate-300" role="status">Loading bookings…</p>}
      {!loading && !error && bookings.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-slate-300">No bookings yet.</p>}
      {!loading && bookings.length > 0 && (
        <section aria-label="Your bookings" className="grid gap-4" aria-live="polite">
          {bookings.map((booking) => (
            <BookingCard booking={booking} key={booking.id} onCancel={handleCancel} pending={pendingBookingId === booking.id} />
          ))}
        </section>
      )}
    </main>
  );
}
