import { useState, type FormEvent } from "react";
import type { CreateEventPayload, UpdateEventPayload } from "../../api/events";
import type { Event } from "../../types/event";

type EventFormValues = {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPriceInr: string;
  totalSeats: string;
};

type Props = {
  event?: Event;
  pending: boolean;
  error: string | null;
  onClose(): void;
  onSave(payload: CreateEventPayload | UpdateEventPayload): Promise<void>;
};

function localInputValue(value?: string): string {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function toKolkataIso(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const calendar = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    calendar.getUTCFullYear() !== year
    || calendar.getUTCMonth() !== month - 1
    || calendar.getUTCDate() !== day
    || calendar.getUTCHours() !== hour
    || calendar.getUTCMinutes() !== minute
  ) return null;
  return new Date(`${value}:00+05:30`).toISOString();
}

function priceAsPaise(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const amount = Number(match[1]) * 100 + Number(match[2]?.padEnd(2, "0") ?? "0");
  return Number.isSafeInteger(amount) && amount <= 2_147_483_647 ? amount : null;
}

function formValues(event?: Event): EventFormValues {
  const ticketPriceInr = event
    ? `${Math.floor(event.ticketPricePaise / 100)}.${String(event.ticketPricePaise % 100).padStart(2, "0")}`
    : "";
  return {
    eventCode: event?.eventCode ?? "",
    name: event?.name ?? "",
    venue: event?.venue ?? "",
    category: event?.category ?? "",
    startsAt: localInputValue(event?.startsAt),
    ticketPriceInr,
    totalSeats: event ? String(event.totalSeats) : "",
  };
}

export function EventFormDialog({ event, pending, error, onClose, onSave }: Props) {
  const [values, setValues] = useState(() => formValues(event));
  const [validationError, setValidationError] = useState<string | null>(null);
  const editing = event !== undefined;

  function change(field: keyof EventFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationError(null);
  }

  async function submit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    const required = [values.eventCode, values.name, values.venue, values.category, values.startsAt, values.ticketPriceInr];
    if (required.some((value) => value.trim() === "") || (!editing && values.totalSeats.trim() === "")) {
      setValidationError("All required event fields must be completed.");
      return;
    }

    const startsAt = toKolkataIso(values.startsAt);
    const ticketPricePaise = priceAsPaise(values.ticketPriceInr);
    const seats = Number(values.totalSeats);
    const validSeats = editing || (Number.isSafeInteger(seats) && seats > 0 && seats <= 2_147_483_647);
    if (!startsAt || ticketPricePaise === null || !validSeats) {
      setValidationError("Enter a valid event date and time, valid price and positive whole number of seats.");
      return;
    }

    const common = {
      eventCode: values.eventCode.trim(),
      name: values.name.trim(),
      venue: values.venue.trim(),
      category: values.category.trim(),
      startsAt,
      ticketPricePaise,
    };
    await onSave(editing ? common : { ...common, totalSeats: seats });
  }

  return (
    <div aria-labelledby="event-form-title" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/80 p-4" role="dialog">
      <section className="my-6 w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-xl font-semibold text-white" id="event-form-title">{editing ? "Edit event" : "Create event"}</h2>
          <button aria-label="Close event form" className="rounded-md px-2 py-1 text-slate-300 hover:bg-slate-800" disabled={pending} onClick={onClose} type="button">×</button>
        </div>
        <form className="mt-5 grid gap-4 sm:grid-cols-2" noValidate onSubmit={submit}>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-code">Event code
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-code" maxLength={100} onChange={(changeEvent) => change("eventCode", changeEvent.currentTarget.value)} required value={values.eventCode} />
          </label>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-name">Name
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-name" maxLength={500} onChange={(changeEvent) => change("name", changeEvent.currentTarget.value)} required value={values.name} />
          </label>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-venue">Venue
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-venue" maxLength={500} onChange={(changeEvent) => change("venue", changeEvent.currentTarget.value)} required value={values.venue} />
          </label>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-category">Category
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-category" maxLength={500} onChange={(changeEvent) => change("category", changeEvent.currentTarget.value)} required value={values.category} />
          </label>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-starts-at">Start date and time (Asia/Kolkata)
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-starts-at" onChange={(changeEvent) => change("startsAt", changeEvent.currentTarget.value)} required type="datetime-local" value={values.startsAt} />
          </label>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-price">Ticket price (INR)
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-price" min="0" onChange={(changeEvent) => change("ticketPriceInr", changeEvent.currentTarget.value)} required step="0.01" type="number" value={values.ticketPriceInr} />
          </label>
          {!editing && <label className="grid gap-1 text-sm text-slate-200" htmlFor="admin-event-seats">Total seats
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="admin-event-seats" min="1" onChange={(changeEvent) => change("totalSeats", changeEvent.currentTarget.value)} required step="1" type="number" value={values.totalSeats} />
          </label>}
          {validationError && <p className="text-sm text-rose-300 sm:col-span-2" role="alert">{validationError}</p>}
          {error && <p className="text-sm text-rose-300 sm:col-span-2" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-3 sm:col-span-2">
            <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" disabled={pending} type="submit">{pending ? "Saving…" : editing ? "Save changes" : "Save event"}</button>
            <button className="rounded-lg border border-slate-700 px-4 py-2 text-slate-200" disabled={pending} onClick={onClose} type="button">Cancel</button>
          </div>
        </form>
      </section>
    </div>
  );
}
