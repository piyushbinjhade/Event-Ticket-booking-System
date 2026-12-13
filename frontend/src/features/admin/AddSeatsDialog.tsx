import { useState, type FormEvent } from "react";

type Props = {
  eventName: string;
  pending: boolean;
  error: string | null;
  onClose(): void;
  onAdd(seats: number): Promise<void>;
};

export function AddSeatsDialog({ eventName, pending, error, onClose, onAdd }: Props) {
  const [value, setValue] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d+$/.test(value)) {
      setValidationError("Enter a positive whole number of seats.");
      return;
    }
    const seats = Number(value);
    if (!Number.isSafeInteger(seats) || seats < 1 || seats > 2_147_483_647) {
      setValidationError("Enter a positive whole number of seats.");
      return;
    }
    setValidationError(null);
    await onAdd(seats);
  }

  return (
    <div aria-labelledby="add-seats-title" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-slate-950/80 p-4" role="dialog">
      <section className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <h2 className="text-xl font-semibold text-white" id="add-seats-title">Add seats</h2>
        <p className="mt-1 text-slate-300">{eventName}</p>
        <form className="mt-5 grid gap-4" noValidate onSubmit={submit}>
          <label className="grid gap-1 text-sm text-slate-200" htmlFor="add-event-seats">Number of seats
            <input className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-white" id="add-event-seats" min="1" onChange={(changeEvent) => { setValue(changeEvent.currentTarget.value); setValidationError(null); }} required step="1" type="number" value={value} />
          </label>
          {validationError && <p className="text-sm text-rose-300" role="alert">{validationError}</p>}
          {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
          <div className="flex gap-3">
            <button className="rounded-lg bg-cyan-400 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50" disabled={pending} type="submit">{pending ? "Adding…" : "Add seats"}</button>
            <button className="rounded-lg border border-slate-700 px-4 py-2 text-slate-200" disabled={pending} onClick={onClose} type="button">Cancel</button>
          </div>
        </form>
      </section>
    </div>
  );
}
