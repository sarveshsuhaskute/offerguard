// Checkout code written by the OfferGuard compiler. Do not edit it by hand.
// Change the OfferLang program and compile it again instead.
//
// Money is in paise. The "_" in 1000_00n separates rupees from paise.

export const SHOP_NAME = "Bundle Bazaar";

export type Product = "shirt" | "mug" | "hat";
export type Offer = "BUNDLE20" | "GIFT100";

/** Units of each product, for example new Map([["shirt", 1n]]). */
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

const PRODUCTS: readonly Product[] = ["shirt", "mug", "hat"];
const OFFERS: readonly Offer[] = ["BUNDLE20", "GIFT100"];
const COUPONS: readonly Offer[] = ["GIFT100"];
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
  const quantity$shirt = cart.get("shirt") ?? 0n;
  const quantity$mug = cart.get("mug") ?? 0n;
  const quantity$hat = cart.get("hat") ?? 0n;

  const subtotal = ((quantity$shirt * 1000_00n) + (quantity$mug * 300_00n)) + (quantity$hat * 250_00n);
  const totalCost = ((quantity$shirt * 700_00n) + (quantity$mug * 180_00n)) + (quantity$hat * 150_00n);
  const line$shirt = quantity$shirt * 1000_00n;
  const line$mug = quantity$mug * 300_00n;
  const line$hat = quantity$hat * 250_00n;
  let cartAmount = (line$shirt + line$mug) + line$hat;

  // BUNDLE20, from line 12 of the program
  const discount$BUNDLE20 = used.has("BUNDLE20")
    ? min(percentOf(cartAmount, 20n), cartAmount)
    : 0n;
  cartAmount -= discount$BUNDLE20;

  // GIFT100, from line 19 of the program
  const discount$GIFT100 = used.has("GIFT100")
    ? min(100_00n, cartAmount)
    : 0n;
  cartAmount -= discount$GIFT100;

  const paid = cartAmount;
  const shopCashback = 0n;
  const partnerCashback = 0n;
  const profit = (paid - shopCashback) - totalCost;
  const customerCost = (paid - shopCashback) - partnerCashback;

  const amounts: { name: Offer; amount: bigint }[] = [
    { name: "BUNDLE20", amount: discount$BUNDLE20 },
    { name: "GIFT100", amount: discount$GIFT100 },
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
  const quantity$shirt = cart.get("shirt") ?? 0n;
  const quantity$mug = cart.get("mug") ?? 0n;
  const quantity$hat = cart.get("hat") ?? 0n;
  const subtotal = ((quantity$shirt * 1000_00n) + (quantity$mug * 300_00n)) + (quantity$hat * 250_00n);
  const c1 = (subtotal >= 2500_00n && quantity$shirt >= 2n) || quantity$mug + quantity$hat >= 3n;
  const c2_1 = subtotal >= 999_01n;
  const c2_2 = quantity$mug >= 1n || quantity$hat >= 1n;
  const eligible: Offer[] = [];
  if (c1) eligible.push("BUNDLE20");
  if (c2_1 && c2_2) eligible.push("GIFT100");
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
