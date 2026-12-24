// The four kinds of value in OfferLang. All are whole numbers stored as bigint, but each
// has its own type, so TypeScript rejects code that passes a percentage as money.
//
// The `unit` field exists only for the type checker. At run time a Money is just a bigint.

/** An amount in paise. */
export type Money = bigint & { readonly unit: "money" };
/** A whole percentage from 1 to 100. */
export type Percent = bigint & { readonly unit: "percent" };
/** A number of units of a product, or a number of coupons. */
export type Quantity = bigint & { readonly unit: "quantity" };
/** A date, stored as the number of days since 1970-01-01. */
export type Day = bigint & { readonly unit: "day" };

export const money = (paise: bigint): Money => paise as Money;
export const percent = (value: bigint): Percent => value as Percent;
export const quantity = (value: bigint): Quantity => value as Quantity;
export const day = (value: bigint): Day => value as Day;

/** Rule M2: rupees with at most two decimals. "99.5" is 9950 paise. */
export function parseMoney(text: string): Money | null {
  const [rupees = "", paise = ""] = text.split(".");
  if (paise.length > 2) return null;
  return money(BigInt(rupees) * 100n + BigInt(paise.padEnd(2, "0")));
}

/** Rule M4: a whole number from 1 to 100. */
export function parsePercent(text: string): Percent | null {
  const value = parseWholeNumber(text);
  return value !== null && value >= 1n && value <= 100n ? percent(value) : null;
}

/** A whole number of 1 or more. */
export function parseQuantity(text: string): Quantity | null {
  const value = parseCount(text);
  return value !== null && value >= 1n ? value : null;
}

/** A whole number of 0 or more, as in "quantity shirt = 0". */
export function parseCount(text: string): Quantity | null {
  const value = parseWholeNumber(text);
  return value === null ? null : quantity(value);
}

function parseWholeNumber(text: string): bigint | null {
  return text.includes(".") ? null : BigInt(text);
}

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Reads YYYY-MM-DD. Returns null for dates that do not exist, such as 2027-02-29. */
export function parseDay(text: string): Day | null {
  const date = new Date(`${text}T00:00:00Z`);
  // JavaScript may turn 29 February into 1 March, so we check that the date is unchanged.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return null;
  return day(BigInt(date.getTime() / MILLISECONDS_PER_DAY));
}

export function formatDay(value: Day): string {
  return new Date(Number(value) * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}

/** Rupees with two decimals. -11500 paise is "-115.00". */
export function formatMoney(value: Money): string {
  const paise = value < 0n ? -value : value;
  const sign = value < 0n ? "-" : "";
  return `${sign}${paise / 100n}.${String(paise % 100n).padStart(2, "0")}`;
}
