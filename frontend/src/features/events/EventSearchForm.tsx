import { useState, type FormEvent } from "react";
import type { EventSearchFilters } from "../../types/event";

type SearchValues = {
  name: string;
  venue: string;
  category: string;
  startDate: string;
  endDate: string;
  minPriceInr: string;
  maxPriceInr: string;
};

const emptyValues: SearchValues = {
  name: "",
  venue: "",
  category: "",
  startDate: "",
  endDate: "",
  minPriceInr: "",
  maxPriceInr: "",
};

type Props = {
  disabled: boolean;
  onSearch(filters: EventSearchFilters): Promise<void>;
  onClear(): Promise<void>;
};

function localDateTimeAsKolkataInstant(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}:00+05:30`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function rupeesAsPaise(value: string): number | undefined {
  if (!value) return undefined;
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return Number.NaN;
  const rupees = Number(match[1]);
  const paise = Number(match[2]?.padEnd(2, "0") ?? "0");
  const total = rupees * 100 + paise;
  return Number.isSafeInteger(total) && total <= 2_147_483_647 ? total : Number.NaN;
}

export function EventSearchForm({ disabled, onSearch, onClear }: Props) {
  const [values, setValues] = useState<SearchValues>(emptyValues);
  const [validationError, setValidationError] = useState<string | null>(null);

  function update(field: keyof SearchValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setValidationError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const minPricePaise = rupeesAsPaise(values.minPriceInr);
    const maxPricePaise = rupeesAsPaise(values.maxPriceInr);
    const startDate = localDateTimeAsKolkataInstant(values.startDate);
    const endDate = localDateTimeAsKolkataInstant(values.endDate);

    if (
      (values.minPriceInr !== "" && minPricePaise === undefined)
      || (values.maxPriceInr !== "" && maxPricePaise === undefined)
      || (values.startDate !== "" && !startDate)
      || (values.endDate !== "" && !endDate)
    ) {
      setValidationError("Enter valid dates and INR prices with up to two decimal places.");
      return;
    }
    if (minPricePaise !== undefined && maxPricePaise !== undefined && minPricePaise > maxPricePaise) {
      setValidationError("Minimum ticket price must not exceed maximum ticket price.");
      return;
    }
    if (startDate && endDate && Date.parse(startDate) > Date.parse(endDate)) {
      setValidationError("Start date must be before or equal to end date.");
      return;
    }

    setValidationError(null);
    const filters: EventSearchFilters = {
      ...(values.name.trim() ? { name: values.name.trim() } : {}),
      ...(values.venue.trim() ? { venue: values.venue.trim() } : {}),
      ...(values.category.trim() ? { category: values.category.trim() } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(minPricePaise !== undefined ? { minPricePaise } : {}),
      ...(maxPricePaise !== undefined ? { maxPricePaise } : {}),
    };
    await onSearch(filters);
  }

  async function clear() {
    setValues(emptyValues);
    setValidationError(null);
    await onClear();
  }

  return (
    <form className="rounded-2xl border border-slate-800 bg-slate-900 p-5" onSubmit={submit}>
      <h2 className="mb-4 text-lg font-semibold">Find an event</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm text-slate-300">
          Event name
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="text" value={values.name} onChange={(event) => update("name", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Venue
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="text" value={values.venue} onChange={(event) => update("venue", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Category
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="text" value={values.category} onChange={(event) => update("category", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Start date
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="datetime-local" value={values.startDate} onChange={(event) => update("startDate", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          End date
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="datetime-local" value={values.endDate} onChange={(event) => update("endDate", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Minimum ticket price (INR)
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="number" min="0" step="0.01" value={values.minPriceInr} onChange={(event) => update("minPriceInr", event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm text-slate-300">
          Maximum ticket price (INR)
          <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" type="number" min="0" step="0.01" value={values.maxPriceInr} onChange={(event) => update("maxPriceInr", event.target.value)} />
        </label>
      </div>
      {validationError && <p className="mt-4 text-sm text-rose-300" role="alert">{validationError}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" disabled={disabled} type="submit">Search events</button>
        <button className="rounded-lg border border-slate-700 px-4 py-2 text-slate-200 disabled:opacity-50" disabled={disabled} onClick={() => void clear()} type="button">Clear filters</button>
      </div>
    </form>
  );
}
