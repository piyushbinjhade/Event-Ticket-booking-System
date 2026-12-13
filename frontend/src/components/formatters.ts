const dateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

const rupeeFormatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const currencySymbol = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
}).formatToParts(0).find((part) => part.type === "currency")?.value ?? "₹";

export function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : dateTimeFormatter.format(date);
}

export function formatPaise(paise: number | bigint): string {
  const amount = typeof paise === "bigint" ? paise : BigInt(paise);
  const rupees = amount / 100n;
  const remainder = String(amount % 100n).padStart(2, "0");
  return `${currencySymbol}${rupeeFormatter.format(rupees)}.${remainder}`;
}
