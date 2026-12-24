// One currency for the whole app (phase 1 has no per-property currency).
// To use another, change this line.
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/**
 * "120.50" → "$120.50". The API sends money as exact strings; it becomes a
 * number only here, for display. Never send the result back to the API.
 */
export function formatMoney(value: string): string {
  return money.format(Number(value));
}
