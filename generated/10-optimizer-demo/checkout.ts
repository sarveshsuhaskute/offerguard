// Checkout code written by the OfferGuard compiler. Do not edit it by hand.
// Change the OfferLang program and compile it again instead.
//
// Money is in paise. The "_" in 1000_00n separates rupees from paise.

export const SHOP_NAME = "Tidy Toys";

export type Product = "robot" | "kite";
export type Offer = "KITES" | "BIGCART" | "FEST5" | "ROBOT20";

/** Units of each product, for example new Map([["robot", 1n]]). */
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

const PRODUCTS: readonly Product[] = ["robot", "kite"];
const OFFERS: readonly Offer[] = ["KITES", "BIGCART", "FEST5", "ROBOT20"];
const COUPONS: readonly Offer[] = ["ROBOT20"];
/** Pairs of offers that cannot be used together. */
const CONFLICTS: readonly (readonly [Offer, Offer])[] = [["KITES", "BIGCART"]];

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
  const quantity$robot = cart.get("robot") ?? 0n;
  const quantity$kite = cart.get("kite") ?? 0n;

  const subtotal = (quantity$robot * 600_00n) + (quantity$kite * 200_00n);
  const totalCost = (quantity$robot * 350_00n) + (quantity$kite * 110_00n);
  let line$robot = quantity$robot * 600_00n;
  let line$kite = quantity$kite * 200_00n;

  // KITES, from line 11 of the program
  const discount$KITES$kite = used.has("KITES")
    ? min((quantity$kite / 4n) * 400_00n, line$kite)
    : 0n;
  line$kite -= discount$KITES$kite;

  // ROBOT20, from line 16 of the program
  const discount$ROBOT20$robot = used.has("ROBOT20")
    ? min(20_00n, line$robot)
    : 0n;
  line$robot -= discount$ROBOT20$robot;

  let cartAmount = line$robot + line$kite;

  // BIGCART, from line 13 of the program
  const discount$BIGCART = used.has("BIGCART")
    ? min(percentOf(cartAmount, 10n), cartAmount)
    : 0n;
  cartAmount -= discount$BIGCART;

  const paid = cartAmount;

  // FEST5, from line 14 of the program
  const cashback$FEST5 = used.has("FEST5")
    ? percentOf(paid, 5n)
    : 0n;

  const shopCashback = cashback$FEST5;
  const partnerCashback = 0n;
  const profit = (paid - shopCashback) - totalCost;
  const customerCost = (paid - shopCashback) - partnerCashback;

  const amounts: { name: Offer; amount: bigint }[] = [
    { name: "KITES", amount: discount$KITES$kite },
    { name: "ROBOT20", amount: discount$ROBOT20$robot },
    { name: "BIGCART", amount: discount$BIGCART },
    { name: "FEST5", amount: cashback$FEST5 },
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
  const quantity$robot = cart.get("robot") ?? 0n;
  const quantity$kite = cart.get("kite") ?? 0n;
  const subtotal = (quantity$robot * 600_00n) + (quantity$kite * 200_00n);
  const c1 = quantity$kite >= 4n;
  const c2 = subtotal >= 1000_00n;
  const c5 = quantity$robot >= 1n;
  const eligible: Offer[] = [];
  if (c1) eligible.push("KITES");
  if (c2) eligible.push("BIGCART");
  if (c2) eligible.push("FEST5");
  if (c5) eligible.push("ROBOT20");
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
