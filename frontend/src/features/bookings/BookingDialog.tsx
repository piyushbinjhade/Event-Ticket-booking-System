import { useState, type FormEvent } from "react";
import { useAuth } from "../../auth/AuthContext";
import { createBooking } from "../../api/bookings";
import { getErrorMessage } from "../../api/http";
import { formatPaise } from "../../components/formatters";
import type { Event } from "../../types/event";

type Props = {
  event: Event;
  onClose(): void;
  onAvailabilityRefresh(): Promise<void>;
};

export function BookingDialog({ event, onClose, onAvailabilityRefresh }: Props) {
  const { token } = useAuth();
  const [tickets, setTickets] = useState("1");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const numericTickets = /^\d+$/.test(tickets) ? Number(tickets) : Number.NaN;
  const validTickets = Number.isSafeInteger(numericTickets)
    && numericTickets > 0
    && numericTickets <= event.availableSeats;
  const totalPaise = validTickets
    ? BigInt(event.ticketPricePaise) * BigInt(numericTickets)
    : 0n;

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    setError(null);
    if (!validTickets) {
      setError("Enter a positive whole number of tickets within the available seats.");
      return;
    }
    if (!token) {
      setError("Sign in is required to book tickets.");
      return;
    }

    setPending(true);
    try {
      await createBooking(token, event.id, numericTickets);
      setConfirmed(true);
      await onAvailabilityRefresh();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <div aria-labelledby="booking-dialog-title" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4" role="dialog">
      <section className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white" id="booking-dialog-title">Book tickets</h2>
            <p className="mt-1 text-slate-300">{event.name}</p>
          </div>
          <button aria-label="Close dialog" className="rounded-md px-2 py-1 text-slate-300 hover:bg-slate-800" disabled={pending} onClick={onClose} type="button">×</button>
        </div>

        {!confirmed && <p className="mt-4 text-sm text-slate-300">{event.availableSeats} available</p>}
        <form className="mt-5 grid gap-4" noValidate onSubmit={submit}>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor={`ticket-count-${event.id}`}>
            Number of tickets
            <input
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              id={`ticket-count-${event.id}`}
              max={event.availableSeats}
              min="1"
              onChange={(changeEvent) => { setTickets(changeEvent.currentTarget.value); setError(null); }}
              step="1"
              type="number"
              value={tickets}
            />
          </label>
          <p aria-live="polite" className="text-sm text-slate-300">{validTickets ? `${numericTickets} ${numericTickets === 1 ? "ticket" : "tickets"} selected` : "Select a valid ticket count"}</p>
          <p className="font-semibold text-white">Total: <span>{formatPaise(totalPaise)}</span></p>
          {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
          {confirmed && <p className="text-sm font-medium text-emerald-300" role="status">Booking confirmed.</p>}
          <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50" disabled={pending || confirmed} type="submit">
            {pending ? "Booking…" : confirmed ? "Booking confirmed" : "Confirm booking"}
          </button>
        </form>
      </section>
    </div>
  );
}
