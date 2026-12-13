import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthContext";
import { getErrorMessage } from "../../api/http";
import { getUpcomingEvents, searchEvents } from "../../api/events";
import type { Event, EventSearchFilters } from "../../types/event";
import { EventCard } from "./EventCard";
import { EventSearchForm } from "./EventSearchForm";

export function EventsDashboard() {
  const { token } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const activeFilters = useRef<EventSearchFilters | undefined>(undefined);

  const load = useCallback(async (filters?: EventSearchFilters) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const result = filters && Object.keys(filters).length > 0
        ? await searchEvents(token, filters)
        : await getUpcomingEvents(token);
      setEvents(result.events.filter((event) => event.deletedAt === null));
    } catch (caught) {
      setEvents([]);
      setError(getErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [token]);

  const search = useCallback((filters: EventSearchFilters) => {
    activeFilters.current = filters;
    return load(filters);
  }, [load]);

  const clearFilters = useCallback(() => {
    activeFilters.current = undefined;
    return load();
  }, [load]);

  const refreshAvailability = useCallback(() => load(activeFilters.current), [load]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">Find your next experience</p>
        <h1 className="mt-2 text-3xl font-bold text-white sm:text-4xl">Upcoming events</h1>
      </div>

      <EventSearchForm disabled={loading} onSearch={search} onClear={clearFilters} />

      <section aria-label="Upcoming event results" aria-live="polite">
        {loading && <p className="py-6 text-slate-300" role="status">Loading events…</p>}
        {!loading && error && <p className="rounded-xl border border-rose-900 bg-rose-950/50 p-4 text-rose-200" role="alert">{error}</p>}
        {!loading && !error && events.length === 0 && <p className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-slate-300">No upcoming events found.</p>}
        {!loading && !error && events.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {events.map((event) => <EventCard event={event} key={event.id} onAvailabilityRefresh={refreshAvailability} />)}
          </div>
        )}
      </section>
    </main>
  );
}
