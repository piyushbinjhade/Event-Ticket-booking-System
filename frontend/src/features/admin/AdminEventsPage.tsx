import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { addEventSeats, createEvent, getUpcomingEvents, softDeleteEvent, updateEvent, type CreateEventPayload, type UpdateEventPayload } from "../../api/events";
import { getErrorMessage } from "../../api/http";
import { formatDateTime, formatPaise } from "../../components/formatters";
import type { Event } from "../../types/event";
import { AddSeatsDialog } from "./AddSeatsDialog";
import { EventFormDialog } from "./EventFormDialog";

type ActiveDialog = { kind: "create" } | { kind: "edit"; event: Event } | { kind: "seats"; event: Event };

function ManagedEventCard({
  event,
  busy,
  onEdit,
  onDelete,
  onAddSeats,
}: {
  event: Event;
  busy: boolean;
  onEdit(): void;
  onDelete(): void;
  onAddSeats(): void;
}) {
  return (
    <article aria-label={event.name} className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-lg shadow-black/10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">{event.category}</p>
          <h2 className="mt-2 text-xl font-semibold text-white">{event.name}</h2>
          <p className="mt-1 text-sm text-slate-400">{event.eventCode}</p>
        </div>
        <span className="rounded-full bg-cyan-950 px-3 py-1 text-xs font-medium text-cyan-200">Upcoming · active</span>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div><dt className="text-slate-400">Venue</dt><dd className="mt-1 text-white">{event.venue}</dd></div>
        <div><dt className="text-slate-400">Starts</dt><dd className="mt-1 text-white"><time dateTime={event.startsAt}>{formatDateTime(event.startsAt)}</time></dd></div>
        <div><dt className="text-slate-400">Ticket price</dt><dd className="mt-1 text-white">{formatPaise(event.ticketPricePaise)}</dd></div>
        <div><dt className="text-slate-400">Capacity</dt><dd className="mt-1 text-white">{event.totalSeats} total seats</dd></div>
        <div><dt className="text-slate-400">Available</dt><dd className="mt-1 text-white">{event.availableSeats} available</dd></div>
      </dl>

      <div className="mt-5 flex flex-wrap gap-2">
        <button className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:border-cyan-500 disabled:opacity-50" disabled={busy} onClick={onEdit} type="button">Edit</button>
        <button className="rounded-lg border border-cyan-800 px-3 py-2 text-sm text-cyan-200 hover:bg-cyan-950 disabled:opacity-50" disabled={busy} onClick={onAddSeats} type="button">Add seats</button>
        <button className="rounded-lg border border-rose-800 px-3 py-2 text-sm text-rose-200 hover:bg-rose-950 disabled:opacity-50" disabled={busy} onClick={onDelete} type="button">Delete</button>
      </div>
    </article>
  );
}

export function AdminEventsPage() {
  const { token } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ActiveDialog | null>(null);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setListError(null);
    try {
      const response = await getUpcomingEvents(token);
      setEvents(response.events.filter((event) => event.deletedAt === null));
    } catch (caught) {
      setEvents([]);
      setListError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  function refreshAfterFeedback() {
    window.setTimeout(() => { void loadEvents(); }, 100);
  }

  function openDialog(next: ActiveDialog) {
    setMutationError(null);
    setNotice(null);
    setDialog(next);
  }

  async function saveEvent(payload: CreateEventPayload | UpdateEventPayload) {
    if (!token || !dialog || (dialog.kind !== "create" && dialog.kind !== "edit")) return;
    const action = dialog.kind === "create" ? "create" : `edit:${dialog.event.id}`;
    setPendingAction(action);
    setMutationError(null);
    try {
      if (dialog.kind === "create") {
        if (!("totalSeats" in payload)) throw new Error("Total seats are required to create an event.");
        await createEvent(token, payload);
        setNotice("Event created.");
      } else {
        const updatePayload: UpdateEventPayload = {
          eventCode: payload.eventCode,
          name: payload.name,
          venue: payload.venue,
          category: payload.category,
          startsAt: payload.startsAt,
          ticketPricePaise: payload.ticketPricePaise,
        };
        await updateEvent(token, dialog.event.id, updatePayload);
        setNotice("Event updated.");
      }
      setDialog(null);
      refreshAfterFeedback();
    } catch (caught) {
      setMutationError(getErrorMessage(caught));
    } finally {
      setPendingAction(null);
    }
  }

  async function deleteEvent(event: Event) {
    if (!token || !window.confirm(`Soft-delete ${event.name}?`)) return;
    const action = `delete:${event.id}`;
    setPendingAction(action);
    setMutationError(null);
    setNotice(null);
    try {
      await softDeleteEvent(token, event.id);
      setNotice("Event deleted.");
      refreshAfterFeedback();
    } catch (caught) {
      setMutationError(getErrorMessage(caught));
    } finally {
      setPendingAction(null);
    }
  }

  async function addSeats(event: Event, seats: number) {
    if (!token) return;
    const action = `seats:${event.id}`;
    setPendingAction(action);
    setMutationError(null);
    try {
      await addEventSeats(token, event.id, seats);
      setNotice("Seats added.");
      setDialog(null);
      refreshAfterFeedback();
    } catch (caught) {
      setMutationError(getErrorMessage(caught));
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">Administrator tools</p>
          <h1 className="mt-2 text-3xl font-bold text-white">Admin event management</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">Upcoming active events only. Past and soft-deleted events are not included in this list.</p>
        </div>
        <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-300" onClick={() => openDialog({ kind: "create" })} type="button">Create event</button>
      </div>

      {notice && <p className="rounded-xl border border-emerald-900 bg-emerald-950/50 p-4 text-emerald-200" role="status">{notice}</p>}
      {mutationError && !dialog && <p className="rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200" role="alert">{mutationError}</p>}
      {loading && <p className="py-4 text-slate-300" role="status">Loading events…</p>}
      {!loading && listError && <p className="rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200" role="alert">{listError}</p>}
      {!loading && !listError && events.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-slate-300">No events to manage.</p>}
      {!loading && !listError && events.length > 0 && (
        <section aria-label="Upcoming active events" className="grid gap-4" aria-live="polite">
          {events.map((event) => {
            const busy = pendingAction !== null;
            return <ManagedEventCard
              busy={busy}
              event={event}
              key={event.id}
              onAddSeats={() => openDialog({ kind: "seats", event })}
              onDelete={() => void deleteEvent(event)}
              onEdit={() => openDialog({ kind: "edit", event })}
            />;
          })}
        </section>
      )}

      {dialog?.kind === "create" && <EventFormDialog error={mutationError} onClose={() => setDialog(null)} onSave={saveEvent} pending={pendingAction === "create"} />}
      {dialog?.kind === "edit" && <EventFormDialog event={dialog.event} error={mutationError} onClose={() => setDialog(null)} onSave={saveEvent} pending={pendingAction === `edit:${dialog.event.id}`} />}
      {dialog?.kind === "seats" && <AddSeatsDialog error={mutationError} eventName={dialog.event.name} onAdd={(seats) => addSeats(dialog.event, seats)} onClose={() => setDialog(null)} pending={pendingAction === `seats:${dialog.event.id}`} />}
    </main>
  );
}
