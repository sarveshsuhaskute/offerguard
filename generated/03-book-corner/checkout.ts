// Checkout code written by the OfferGuard compiler. Do not edit it by hand.
// Change the OfferLang program and compile it again instead.
//
// Money is in paise. The "_" in 1000_00n separates rupees from paise.

export const SHOP_NAME = "Book Corner";

export type Product = "novel" | "textbook";
export type Offer = "READ15" | "FLAT75";

/** Units of each product, for example new Map([["novel", 1n]]). */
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

const PRODUCTS: readonly Product[] = ["novel", "textbook"];
const OFFERS: readonly Offer[] = ["READ15", "FLAT75"];
const COUPONS: readonly Offer[] = ["FLAT75"];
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
  const quantity$novel = cart.get("novel") ?? 0n;
  const quantity$textbook = cart.get("textbook") ?? 0n;

  const subtotal = (quantity$novel * 400_00n) + (quantity$textbook * 900_00n);
  const totalCost = (quantity$novel * 240_00n) + (quantity$textbook * 650_00n);
  const line$novel = quantity$novel * 400_00n;
  const line$textbook = quantity$textbook * 900_00n;
  let cartAmount = line$novel + line$textbook;

  // READ15, from line 10 of the program
  const discount$READ15 = used.has("READ15")
    ? min(min(percentOf(cartAmount, 15n), 100_00n), cartAmount)
    : 0n;
  cartAmount -= discount$READ15;

  // FLAT75, from line 11 of the program
  const discount$FLAT75 = used.has("FLAT75")
    ? min(75_00n, cartAmount)
    : 0n;
  cartAmount -= discount$FLAT75;

  const paid = cartAmount;
  const shopCashback = 0n;
  const partnerCashback = 0n;
  const profit = (paid - shopCashback) - totalCost;
  const customerCost = (paid - shopCashback) - partnerCashback;

  const amounts: { name: Offer; amount: bigint }[] = [
    { name: "READ15", amount: discount$READ15 },
    { name: "FLAT75", amount: discount$FLAT75 },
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
  const quantity$novel = cart.get("novel") ?? 0n;
  const quantity$textbook = cart.get("textbook") ?? 0n;
  const subtotal = (quantity$novel * 400_00n) + (quantity$textbook * 900_00n);
  const c1 = subtotal >= 1000_00n;
  const eligible: Offer[] = [];
  eligible.push("READ15");
  if (c1) eligible.push("FLAT75");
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
