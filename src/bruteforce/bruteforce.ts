// The brute-force checker. It tries every cart, date and combination of offers, one by one.
//
// It exists to check the rest of the compiler, so it must stay independent. It is written
// directly from docs/semantics.md and never imports anything from src/ir, the verifier or
// the code generator. The only thing it shares with them is the checked program.
//
// The number of carts is (limit + 1) ^ products, so it is usable only for small shops.
import type {
  CheckedAmount, CheckedCondition, CheckedOffer, CheckedProgram,
} from "../semantics/checked.ts";
import { parseDay } from "../semantics/values.ts";

/** Units of each product. A missing product means 0. */
export type Cart = ReadonlyMap<string, bigint>;

export interface PricedOrder {
  cart: Cart;
  /** Names of the offers used, in declaration order. */
  offers: string[];
  subtotal: bigint;
  paid: bigint;
  shopCashback: bigint;
  partnerCashback: bigint;
  totalCost: bigint;
  profit: bigint;
  customerCost: bigint;
}

export interface BruteForceResult {
  verdict: "SAFE" | "UNSAFE";
  /** The order with the lowest profit and, among those, the fewest units (rule V2). */
  worst: PricedOrder;
  /** How many orders were priced. */
  ordersChecked: number;
}

export function bruteForce(program: CheckedProgram): BruteForceResult {
  let worst: PricedOrder | null = null;
  let ordersChecked = 0;
  for (const cart of allCarts(program)) {
    for (const day of importantDays(program)) {
      for (const offers of allowedCombinations(program, cart, day)) {
        const order = priceOrder(program, cart, offers);
        ordersChecked += 1;
        if (worst === null || isWorse(order, worst)) worst = order;
      }
    }
  }
  if (worst === null) throw new Error("a checked program always has at least one cart");
  const verdict = worst.profit >= program.requiredProfit ? "SAFE" : "UNSAFE";
  return { verdict, worst, ordersChecked };
}

function isWorse(a: PricedOrder, b: PricedOrder): boolean {
  if (a.profit !== b.profit) return a.profit < b.profit;
  return countUnits(a.cart) < countUnits(b.cart);
}

/** The combination that checkout must choose (rules K2 and K3). */
export function bestForCustomer(program: CheckedProgram, cart: Cart, day: bigint): PricedOrder {
  // Written as 0 for a used offer and 1 for an unused one, in declaration order, the
  // combination that rule K3 prefers is the one that comes first alphabetically.
  const declarationKey = ({ offers }: PricedOrder): string =>
    program.offers.map(({ name }) => (offers.includes(name) ? "0" : "1")).join("");

  const orders = allowedCombinations(program, cart, day).map((offers) =>
    priceOrder(program, cart, offers),
  );
  orders.sort((a, b) => {
    if (a.customerCost !== b.customerCost) return a.customerCost < b.customerCost ? -1 : 1;
    if (a.offers.length !== b.offers.length) return a.offers.length - b.offers.length;
    return declarationKey(a) < declarationKey(b) ? -1 : 1;
  });
  return orders[0]!; // The empty combination is always allowed, so there is a first one.
}

// Carts

/** Every cart within the limits except the empty one (rules P3 and P5). */
export function allCarts(program: CheckedProgram): Cart[] {
  let carts: Map<string, bigint>[] = [new Map()];
  for (const { name } of program.products) {
    const larger: Map<string, bigint>[] = [];
    for (const cart of carts) {
      for (let units = 0n; units <= program.quantityLimit; units++) {
        larger.push(new Map(cart).set(name, units));
      }
    }
    carts = larger;
  }
  return carts.filter((cart) => countUnits(cart) > 0n);
}

function countUnits(cart: Cart): bigint {
  return total([...cart.values()]);
}

// Dates

/**
 * The days that need checking. Trying every start and end date is enough. Suppose some
 * offers are all active on a day. Then they are also all active on the latest of their
 * start dates or, if none of them has a start date, on the earliest of their end dates.
 */
export function importantDays(program: CheckedProgram): bigint[] {
  const days = new Set<bigint>();
  for (const { starts, ends } of program.offers) {
    if (starts !== null) days.add(starts);
    if (ends !== null) days.add(ends);
  }
  // Without any dates, every day gives the same result, so one fixed day is enough.
  return days.size > 0 ? [...days].sort((a, b) => Number(a - b)) : [parseDay("2027-01-01")!];
}

// Combinations

/** Section 5 of the semantics. Starts from the empty combination and adds offers in turn. */
export function allowedCombinations(
  program: CheckedProgram,
  cart: Cart,
  day: bigint,
): CheckedOffer[][] {
  let combinations: CheckedOffer[][] = [[]];
  for (const offer of program.offers) {
    if (!isEligible(program, offer, cart, day)) continue;
    const withOffer = combinations
      .filter((others) => canJoin(program, offer, others))
      .map((others) => [...others, offer]);
    combinations = combinations.concat(withOffer);
  }
  return combinations;
}

/** Section 4 of the semantics. */
function isEligible(
  program: CheckedProgram,
  offer: CheckedOffer,
  cart: Cart,
  day: bigint,
): boolean {
  const { starts, ends, minCart, when, action } = offer;
  if (starts !== null && day < starts) return false; // E1
  if (ends !== null && day > ends) return false; // E1
  if (minCart !== null && subtotalOf(program, cart) < minCart) return false; // E2
  if (when !== null && !isTrue(program, cart, when)) return false; // E5
  switch (action.kind) {
    case "percentOffProducts":
    case "moneyOffProducts":
      return action.products.some((product) => unitsOf(cart, product) >= 1n); // E3
    case "buyGet":
      return action.products.some(
        (product) => unitsOf(cart, product) >= action.buy + action.free, // E4
      );
    default:
      return true;
  }
}

/** Follows the condition exactly as it was written, operator by operator. */
function isTrue(program: CheckedProgram, cart: Cart, condition: CheckedCondition): boolean {
  switch (condition.kind) {
    case "or":
      return isTrue(program, cart, condition.left) || isTrue(program, cart, condition.right);
    case "and":
      return isTrue(program, cart, condition.left) && isTrue(program, cart, condition.right);
    case "not":
      return !isTrue(program, cart, condition.operand);
    case "comparison": {
      const left = amountOf(program, cart, condition.left);
      const right = amountOf(program, cart, condition.right);
      switch (condition.operator) {
        case ">=":
          return left >= right;
        case "<=":
          return left <= right;
        case ">":
          return left > right;
        case "<":
          return left < right;
        case "=":
          return left === right;
      }
    }
  }
}

function amountOf(program: CheckedProgram, cart: Cart, amount: CheckedAmount): bigint {
  switch (amount.kind) {
    case "constant":
      return amount.value;
    case "cart":
      return subtotalOf(program, cart);
    case "quantity":
      return unitsOf(cart, amount.product);
    case "sum":
      return amountOf(program, cart, amount.left) + amountOf(program, cart, amount.right);
  }
}

function canJoin(program: CheckedProgram, offer: CheckedOffer, others: CheckedOffer[]): boolean {
  const hasConflict = others.some(
    (other) => other.notWith.includes(offer.name) || offer.notWith.includes(other.name), // C2
  );
  const coupons = [...others, offer].filter(({ type }) => type === "coupon").length;
  return !hasConflict && BigInt(coupons) <= program.couponLimit; // C3
}

// Prices

/** Sections 6 and 7 of the semantics. `offers` must be in declaration order. */
export function priceOrder(
  program: CheckedProgram,
  cart: Cart,
  offers: CheckedOffer[],
): PricedOrder {
  // B1, stage 1: product offers change the lines.
  const lines = new Map(
    program.products.map(({ name, price }) => [name, price * unitsOf(cart, name)]),
  );
  for (const offer of offers) {
    applyProductOffer(program, cart, offer, lines);
  }

  // B2 to B5: cart percentages, then flat amounts.
  let paid = total([...lines.values()]);
  for (const { action, cap } of offers) {
    if (action.kind === "percentOffCart") paid -= percentOf(paid, action.percent, cap);
  }
  for (const { action } of offers) {
    if (action.kind === "moneyOffCart") paid = paid > action.amount ? paid - action.amount : 0n;
  }

  // B6, stage 4: every cashback uses the same amount paid.
  let shopCashback = 0n;
  let partnerCashback = 0n;
  for (const { action, cap } of offers) {
    if (!("funder" in action)) continue;
    let cashback: bigint;
    if (action.kind === "cashback") cashback = percentOf(paid, action.percent, cap);
    else cashback = action.amount < paid ? action.amount : paid;
    if (action.funder === "shop") shopCashback += cashback;
    else partnerCashback += cashback;
  }

  const totalCost = total(
    program.products.map(({ name, cost }) => cost * unitsOf(cart, name)),
  );
  return {
    cart,
    offers: offers.map(({ name }) => name),
    subtotal: subtotalOf(program, cart),
    paid,
    shopCashback,
    partnerCashback,
    totalCost,
    profit: paid - shopCashback - totalCost, // R2
    customerCost: paid - shopCashback - partnerCashback, // R3
  };
}

function applyProductOffer(
  program: CheckedProgram,
  cart: Cart,
  { action, cap }: CheckedOffer,
  lines: Map<string, bigint>,
): void {
  if (!("products" in action)) return;
  // The flat amount or cap that the lines still have to share. null means no limit.
  let left: bigint | null = action.kind === "moneyOffProducts" ? action.amount : cap;

  for (const { name, price } of program.products) {
    if (!action.products.includes(name)) continue;
    const line = lines.get(name)!;
    let discount: bigint;
    if (action.kind === "percentOffProducts") {
      discount = percentOf(line, action.percent, left);
    } else if (action.kind === "moneyOffProducts") {
      discount = left!;
    } else {
      const group = action.buy + action.free;
      discount = (unitsOf(cart, name) / group) * action.free * price;
    }
    if (discount > line) discount = line; // M6
    if (left !== null) left -= discount;
    lines.set(name, line - discount);
  }
}

/** Rule M5, reduced to the cap if there is one. */
function percentOf(amount: bigint, percent: bigint, cap: bigint | null): bigint {
  const result = (amount * percent) / 100n;
  return cap !== null && result > cap ? cap : result;
}

function subtotalOf(program: CheckedProgram, cart: Cart): bigint {
  return total(program.products.map(({ name, price }) => price * unitsOf(cart, name)));
}

function unitsOf(cart: Cart, product: string): bigint {
  return cart.get(product) ?? 0n;
}

function total(amounts: bigint[]): bigint {
  return amounts.reduce((sum, amount) => sum + amount, 0n);
}
