import type { Event } from "../../types/event";
import { useState } from "react";
import { BookingDialog } from "../bookings/BookingDialog";

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

const priceFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

export function EventCard({ event, onAvailabilityRefresh }: { event: Event; onAvailabilityRefresh(): Promise<void> }) {
  const [bookingOpen, setBookingOpen] = useState(false);
  const startsAt = new Date(event.startsAt);
  const isPast = Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= Date.now();
  const soldOut = event.availableSeats <= 0;

  return (
    <article aria-label={event.name} className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-lg shadow-black/10">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">{event.category}</p>
        <h2 className="mt-2 text-xl font-semibold text-white">
          {event.name.split(/(\s+)/).map((part, index) => <span key={`${index}-${part}`}>{part}</span>)}
        </h2>
        <p className="mt-2 text-slate-300">{event.venue}</p>
        <time className="mt-1 block text-sm text-slate-400" dateTime={event.startsAt}>{dateFormatter.format(startsAt)}</time>
      </div>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-semibold text-white">{priceFormatter.format(event.ticketPricePaise / 100)}</p>
          {soldOut ? <p className="mt-1 text-sm font-medium text-rose-300">Sold out</p> : <p className="mt-1 text-sm text-slate-400">{event.availableSeats} available</p>}
          {isPast && <p className="mt-1 text-sm text-slate-400">Event has started</p>}
        </div>
        <button
          className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={soldOut || isPast}
          onClick={() => setBookingOpen(true)}
          type="button"
        >Book tickets</button>
      </div>
      {bookingOpen && <BookingDialog event={event} onAvailabilityRefresh={onAvailabilityRefresh} onClose={() => setBookingOpen(false)} />}
    </article>
  );
}
