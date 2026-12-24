// Turns an order found by Z3 into a step-by-step bill, using the IR evaluator.
import { runSteps, type Order } from "../ir/evaluate.ts";
import { comparisonsIn, type IrProgram, type Step } from "../ir/ir.ts";
import type { Span } from "../diagnostics.ts";

/** A product or offer, and where it is declared. */
export interface Source {
  name: string;
  span: Span;
}

export interface BillRow {
  label: string;
  /** Added to the total if positive, taken off if negative. Totals are not added again. */
  amount: bigint;
  isTotal: boolean;
  source?: Source;
}

export interface BilledOrder {
  /** Only products that are in the cart. */
  cart: Map<string, bigint>;
  /** A day on which the order is possible, or null if its offers have no dates. */
  day: bigint | null;
  /** The offers that took money from the shop on this order (rule V5). */
  offers: Source[];
  rows: BillRow[];
  paid: bigint;
  shopCashback: bigint;
  totalCost: bigint;
  profit: bigint;
}

/**
 * Offers that took nothing from the shop are left out, because they did not affect the
 * profit: a discount of 0, or cashback that the partner pays for.
 */
export function billOrder(
  ir: IrProgram,
  order: Order,
  chosenOffers: ReadonlySet<string>,
): BilledOrder {
  const costly = new Set<string>();
  runSteps(ir, order, chosenOffers, (step, value) => {
    if (takesFromShop(step) && value > 0n) costly.add(step.offer);
  });
  const offers = ir.offers.filter(({ name }) => costly.has(name));

  const rows: BillRow[] = [];
  const variables = runSteps(ir, order, costly, (step, value) => {
    const row = billRow(ir, order, step, value);
    if (row !== null) rows.push(row);
  });
  const read = (name: string): bigint => variables.get(name)!;
  const total = (label: string, amount: bigint): BillRow => ({ label, amount, isTotal: true });
  if (read("shopCashback") > 0n) {
    rows.push(total("Shop keeps", read("paid") - read("shopCashback")));
  }
  rows.push({ label: "Cost of products", amount: -read("totalCost"), isTotal: false });
  rows.push(total("Profit", read("profit")));

  return {
    cart: new Map([...order.cart].filter(([, units]) => units > 0n)),
    day: offers.some((offer) => hasDates(ir, offer.name)) ? order.day : null,
    offers: offers.map(({ name, span }) => ({ name, span })),
    rows,
    paid: read("paid"),
    shopCashback: read("shopCashback"),
    totalCost: read("totalCost"),
    profit: read("profit"),
  };
}

function takesFromShop(step: Step): step is Exclude<Step, { kind: "set" }> {
  return step.kind === "discount" || (step.kind === "cashback" && step.funder === "shop");
}

/** The row for one IR step, or null if the step does not appear on a bill. */
function billRow(ir: IrProgram, order: Order, step: Step, value: bigint): BillRow | null {
  if (step.kind === "set") {
    if (step.target === "paid") return { label: "Customer pays", amount: value, isTotal: true };
    const product = ir.products.find(({ name }) => step.target === `line.${name}`);
    const units = order.cart.get(product?.name ?? "") ?? 0n;
    if (product === undefined || units === 0n) return null;
    return { label: `${units} x ${product.name}`, amount: value, isTotal: false, source: product };
  }
  if (value === 0n) return null;
  const source = ir.offers.find(({ name }) => name === step.offer)!;
  let label = step.offer;
  if (step.kind === "cashback") label += " cashback";
  else if (step.from.startsWith("line.")) label += ` on ${step.from.slice("line.".length)}`;
  return { label, amount: -value, isTotal: false, source };
}

function hasDates(ir: IrProgram, offerName: string): boolean {
  const ids = ir.offers.find(({ name }) => name === offerName)!.conditions;
  return ir.conditions
    .filter(({ id }) => ids.includes(id))
    .flatMap(({ test }) => comparisonsIn(test))
    .some(({ left, right }) => left.kind === "day" || right.kind === "day");
}
