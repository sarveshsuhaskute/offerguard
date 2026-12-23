// Checkout code written by the OfferGuard compiler. Do not edit it by hand.
// Change the OfferLang program and compile it again instead.
//
// Money is in paise. The "_" in 1000_00n separates rupees from paise.

export const SHOP_NAME = "Stationery Stop";

export type Product = "pen" | "notebook" | "bag";
export type Offer = "WRITE12" | "NOTE10" | "UPI3";

/** Units of each product, for example new Map([["pen", 1n]]). */
export type Cart = ReadonlyMap<Product, bigint>;

export interface Bill {
  /** The offers used and what each one gave, in the order they were applied. */
  offers: { name: Offer; amount: bigint }[];
  subtotal: bigint;
  paid: bigint;
  shopCashback: bigint;
  partnerCashback: bigint;
  totalCost: bigint;
  profit: bigint;
  /** What the customer finally spends: paid, minus all cashback. */
  customerCost: bigint;
}

const PRODUCTS: readonly Product[] = ["pen", "notebook", "bag"];
const OFFERS: readonly Offer[] = ["WRITE12", "NOTE10", "UPI3"];
const COUPONS: readonly Offer[] = ["NOTE10"];
/** Pairs of offers that cannot be used together. */
const CONFLICTS: readonly (readonly [Offer, Offer])[] = [];

const QUANTITY_LIMIT = 4n;
const COUPON_LIMIT = 1;

/**
 * Prices an order with the allowed combination of offers that costs the customer least.
 * The date is written YYYY-MM-DD.
 */
export function checkout(cart: Cart, date: string): Bill {
  checkInput(cart, date);
  let best = priceWith(cart, new Set());
  for (const combination of allowedCombinations(eligibleOffers(cart, date))) {
    const bill = priceWith(cart, new Set(combination));
    if (isBetter(bill, best)) best = bill;
  }
  return best;
}

/** The pricing steps, using exactly the given offers. It does not check if they are allowed. */
export function priceWith(cart: Cart, used: ReadonlySet<Offer>): Bill {
  const quantity$pen = cart.get("pen") ?? 0n;
  const quantity$notebook = cart.get("notebook") ?? 0n;
  const quantity$bag = cart.get("bag") ?? 0n;

  const subtotal = ((quantity$pen * 99_99n) + (quantity$notebook * 150_50n)) + (quantity$bag * 800_00n);
  const totalCost = ((quantity$pen * 60_00n) + (quantity$notebook * 90_00n)) + (quantity$bag * 700_00n);
  let line$pen = quantity$pen * 99_99n;
  let line$notebook = quantity$notebook * 150_50n;
  const line$bag = quantity$bag * 800_00n;

  // WRITE12, from line 11 of the program
  const discount$WRITE12$pen = used.has("WRITE12")
    ? min(min(percentOf(line$pen, 12n), 40_00n), line$pen)
    : 0n;
  line$pen -= discount$WRITE12$pen;

  // WRITE12, from line 11 of the program
  const discount$WRITE12$notebook = used.has("WRITE12")
    ? min(min(percentOf(line$notebook, 12n), 40_00n - discount$WRITE12$pen), line$notebook)
    : 0n;
  line$notebook -= discount$WRITE12$notebook;

  // NOTE10, from line 12 of the program
  const discount$NOTE10$notebook = used.has("NOTE10")
    ? min(10_00n, line$notebook)
    : 0n;
  line$notebook -= discount$NOTE10$notebook;

  const cartAmount = (line$pen + line$notebook) + line$bag;
  const paid = cartAmount;

  // UPI3, from line 13 of the program
  const cashback$UPI3 = used.has("UPI3")
    ? min(percentOf(paid, 3n), 25_00n)
    : 0n;

  const shopCashback = cashback$UPI3;
  const partnerCashback = 0n;
  const profit = (paid - shopCashback) - totalCost;
  const customerCost = (paid - shopCashback) - partnerCashback;

  const amounts: { name: Offer; amount: bigint }[] = [
    { name: "WRITE12", amount: discount$WRITE12$pen + discount$WRITE12$notebook },
    { name: "NOTE10", amount: discount$NOTE10$notebook },
    { name: "UPI3", amount: cashback$UPI3 },
  ];
  return {
    offers: amounts.filter(({ name }) => used.has(name)),
    subtotal,
    paid,
    shopCashback,
    partnerCashback,
    totalCost,
    profit,
    customerCost,
  };
}

/** The offers whose own conditions are met by this cart on this date (YYYY-MM-DD). */
function eligibleOffers(cart: Cart, date: string): Offer[] {
  const quantity$pen = cart.get("pen") ?? 0n;
  const quantity$notebook = cart.get("notebook") ?? 0n;
  const c1 = quantity$pen >= 1n || quantity$notebook >= 1n;
  const c2 = quantity$notebook >= 1n;
  const eligible: Offer[] = [];
  if (c1) eligible.push("WRITE12");
  if (c2) eligible.push("NOTE10");
  eligible.push("UPI3");
  return eligible;
}

/** Starts from no offers and adds each eligible offer to every combination that allows it. */
function allowedCombinations(eligible: Offer[]): Offer[][] {
  let combinations: Offer[][] = [[]];
  for (const offer of eligible) {
    const withOffer = combinations.map((others) => [...others, offer]).filter(isAllowed);
    combinations = [...combinations, ...withOffer];
  }
  return combinations;
}

function isAllowed(combination: Offer[]): boolean {
  const coupons = combination.filter((offer) => COUPONS.includes(offer)).length;
  const hasConflict = CONFLICTS.some(
    ([first, second]) => combination.includes(first) && combination.includes(second),
  );
  return coupons <= COUPON_LIMIT && !hasConflict;
}

/** The lower cost wins, then fewer offers, then the offer that was declared first. */
function isBetter(a: Bill, b: Bill): boolean {
  if (a.customerCost !== b.customerCost) return a.customerCost < b.customerCost;
  if (a.offers.length !== b.offers.length) return a.offers.length < b.offers.length;
  for (const offer of OFFERS) {
    const inA = a.offers.some(({ name }) => name === offer);
    const inB = b.offers.some(({ name }) => name === offer);
    if (inA !== inB) return inA;
  }
  return false;
}

function checkInput(cart: Cart, date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("The date must be written YYYY-MM-DD");
  }
  let units = 0n;
  for (const [product, quantity] of cart) {
    if (!PRODUCTS.includes(product)) {
      throw new Error(`Unknown product: ${product}`);
    }
    if (quantity < 0n || quantity > QUANTITY_LIMIT) {
      throw new Error(`The quantity of ${product} must be from 0 to ${QUANTITY_LIMIT}`);
    }
    units += quantity;
  }
  if (units === 0n) {
    throw new Error("The cart is empty");
  }
}

/** Rounds down to a whole paisa, because dividing bigint values drops the fraction. */
function percentOf(amount: bigint, percent: bigint): bigint {
  return (amount * percent) / 100n;
}

function min(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}
