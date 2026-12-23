// Phase 6, part 2: the verifier.
//
// It asks Z3 two questions:
//   1. Is there an allowed order whose profit is below the required profit?
//      "No" is a proof, so the answer is SAFE. "Yes" comes with an order, so it is UNSAFE.
//   2. Which order has the lowest profit and, among those, the fewest units?
//
// The first question decides the verdict, so running out of time on the second one never
// changes it. Running out of time on the first one gives UNKNOWN, never SAFE.
import { isAllowed } from "../ir/evaluate.ts";
import type { IrProgram } from "../ir/ir.ts";
import { billOrder, type BilledOrder, type Source } from "./order.ts";
import { replay } from "./replay.ts";
import { translate, type IntExpr, type Translation } from "./translate.ts";
import { checkWithin, getContext, type Z3Context } from "./z3.ts";

export type Verification =
  | {
      verdict: "SAFE";
      /** The order with the lowest profit. null if there was no time to find it. */
      lowest: BilledOrder | null;
      milliseconds: number;
    }
  | {
      verdict: "UNSAFE";
      order: BilledOrder;
      /** False if there was no time to prove that no other order is worse. */
      isWorst: boolean;
      /** The offers to blame or, if there are none, the products (rule V5). */
      responsible: Source[];
      milliseconds: number;
    }
  | { verdict: "UNKNOWN"; milliseconds: number };

export interface VerifyOptions {
  /** The time limit for both questions together. */
  timeoutMilliseconds: number;
}

export const DEFAULT_OPTIONS: VerifyOptions = { timeoutMilliseconds: 60_000 };

export async function verify(
  ir: IrProgram,
  options: VerifyOptions = DEFAULT_OPTIONS,
): Promise<Verification> {
  const z3 = await getContext();
  const start = performance.now();
  const elapsed = (): number => performance.now() - start;
  const timeLeft = (): number =>
    Math.max(1, Math.floor(options.timeoutMilliseconds - elapsed()));

  const translation = translate(ir, z3);
  const losing = await findLosingOrder(ir, z3, translation, timeLeft());
  if (losing === "unknown") return { verdict: "UNKNOWN", milliseconds: elapsed() };

  const lowest = await findLowestProfit(ir, z3, translation, timeLeft());

  if (losing === "none") {
    if (lowest !== null && lowest.profit < ir.requiredProfit) {
      throw new Error("Z3 contradicted itself: a losing order exists in a safe program");
    }
    return { verdict: "SAFE", lowest, milliseconds: elapsed() };
  }

  const order = lowest ?? losing;
  if (order.profit >= ir.requiredProfit) {
    throw new Error("Z3 contradicted itself: no losing order exists in an unsafe program");
  }
  await replay(ir, order);
  return {
    verdict: "UNSAFE",
    order,
    isWorst: lowest !== null,
    responsible: findResponsible(ir, order),
    milliseconds: elapsed(),
  };
}

/** Asks only question 1. This is enough to decide if a program is safe, and is faster. */
export async function hasLosingOrder(
  ir: IrProgram,
  timeoutMilliseconds: number,
): Promise<BilledOrder | "none" | "unknown"> {
  const z3 = await getContext();
  return findLosingOrder(ir, z3, translate(ir, z3), timeoutMilliseconds);
}

/** Question 1. */
async function findLosingOrder(
  ir: IrProgram,
  z3: Z3Context,
  translation: Translation,
  timeout: number,
): Promise<BilledOrder | "none" | "unknown"> {
  const solver = new z3.Solver();
  solver.add(...translation.constraints);
  solver.add(translation.profit.lt(z3.Int.val(ir.requiredProfit)));
  try {
    switch (await checkWithin(solver, timeout)) {
      case "unsat":
        return "none";
      case "sat":
        return readOrder(ir, z3, translation, solver.model());
      case "unknown":
        return "unknown";
    }
  } finally {
    solver.release(); // Gives the memory back to Z3 now, not at some later time.
  }
}

/** Question 2. Z3 handles the two goals in order of importance: profit first, then units. */
async function findLowestProfit(
  ir: IrProgram,
  z3: Z3Context,
  translation: Translation,
  timeout: number,
): Promise<BilledOrder | null> {
  const optimizer = new z3.Optimize();
  optimizer.add(...translation.constraints);
  optimizer.minimize(translation.profit);
  optimizer.minimize(translation.units);
  try {
    // Only "sat" means that the lowest value was reached and proved.
    if ((await checkWithin(optimizer, timeout)) !== "sat") return null;
    return readOrder(ir, z3, translation, optimizer.model());
  } finally {
    optimizer.release();
  }
}

type Model = ReturnType<InstanceType<Z3Context["Solver"]>["model"]>;

/**
 * Reads the unknowns from Z3's answer and prices the order again with the IR evaluator.
 * We do not take Z3's word for the profit: a difference means a bug in the translation.
 */
function readOrder(
  ir: IrProgram,
  z3: Z3Context,
  { quantities, used, day, profit }: Translation,
  model: Model,
): BilledOrder {
  const readInt = (expr: IntExpr): bigint => {
    const value = model.eval(expr, true);
    if (!z3.isIntVal(value)) throw new Error("Z3 returned a value that is not a number");
    return value.value();
  };
  const order = {
    cart: new Map([...quantities].map(([name, quantity]) => [name, readInt(quantity)])),
    day: readInt(day),
  };
  const offers = new Set(
    [...used].filter(([, isUsed]) => z3.isTrue(model.eval(isUsed, true))).map(([name]) => name),
  );

  const billed = billOrder(ir, order, offers);
  if (!isAllowed(ir, order, offers) || billed.profit !== readInt(profit)) {
    throw new Error("Z3 and the IR evaluator disagree about an order");
  }
  return billed;
}

function findResponsible(ir: IrProgram, order: BilledOrder): Source[] {
  if (order.offers.length > 0) return order.offers;
  return ir.products.filter(({ name }) => order.cart.has(name));
}
