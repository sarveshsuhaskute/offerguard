// Phase 4: lowering. It turns a checked program into IR.
//
// Lowering is a direct translation of docs/semantics.md and does not try to be clever.
// For example, it writes 2 + 1 for "buy 2 get 1". The optimizer simplifies that later.
import type {
  Action, CheckedAmount, CheckedCondition, CheckedOffer, CheckedProgram,
} from "../semantics/checked.ts";
import { checkIr } from "./check.ts";
import {
  atLeast, binary, constant, orderDay, quantityOf, sum, variable,
  type Condition, type Conflict, type Expr, type IrOffer, type IrProgram, type Step, type Test,
} from "./ir.ts";

export function lower(program: CheckedProgram): IrProgram {
  const { offers, conditions } = lowerOffers(program);
  const ir: IrProgram = {
    title: program.title,
    quantityLimit: program.quantityLimit,
    couponLimit: program.couponLimit,
    requiredProfit: program.requiredProfit,
    products: program.products.map(({ name, span }) => ({ name, span })),
    offers,
    setup: [
      { kind: "set", target: "subtotal", value: totalOf(program, "price") },
      { kind: "set", target: "totalCost", value: totalOf(program, "cost") },
    ],
    conditions,
    conflicts: program.offers.flatMap(({ name, notWith }) =>
      notWith.map((other): Conflict => [name, other]),
    ),
    steps: lowerSteps(program),
  };
  checkIr(ir);
  return ir;
}

/** quantity * price (or cost), added up over all products. */
function totalOf(program: CheckedProgram, field: "price" | "cost"): Expr {
  return sum(
    program.products.map((product) =>
      binary("mul", quantityOf(product.name), constant("money", product[field])),
    ),
  );
}

// Eligibility (rules E1 to E5)

function lowerOffers(program: CheckedProgram): { offers: IrOffer[]; conditions: Condition[] } {
  const conditions: Condition[] = [];
  const offers = program.offers.map((offer): IrOffer => {
    const ids = eligibility(offer).map((test) => {
      const id = `c${conditions.length + 1}`;
      conditions.push({ id, test });
      return id;
    });
    return {
      name: offer.name,
      isCoupon: offer.type === "coupon",
      conditions: ids,
      span: offer.span,
    };
  });
  return { offers, conditions };
}

/** All of the returned conditions must hold. */
function eligibility({ starts, ends, minCart, when, action }: CheckedOffer): Test[] {
  const conditions: Test[] = [];
  if (starts !== null) {
    conditions.push(atLeast(orderDay, constant("day", starts)));
  }
  if (ends !== null) {
    conditions.push(atLeast(constant("day", ends), orderDay));
  }
  if (minCart !== null) {
    conditions.push(atLeast(variable("subtotal"), constant("money", minCart)));
  }
  if (when !== null) {
    conditions.push(lowerCondition(when));
  }
  if ("products" in action) {
    const needed = action.kind === "buyGet" ? groupSize(action) : constant("quantity", 1n);
    conditions.push({
      kind: "or",
      parts: action.products.map((product) => atLeast(quantityOf(product), needed)),
    });
  }
  return conditions;
}

function lowerCondition(condition: CheckedCondition): Test {
  switch (condition.kind) {
    case "or":
    case "and":
      return {
        kind: condition.kind,
        parts: [lowerCondition(condition.left), lowerCondition(condition.right)],
      };
    case "not":
      return { kind: "not", part: lowerCondition(condition.operand) };
    case "comparison": {
      const { operator, type } = condition;
      const left = lowerAmount(condition.left, type);
      const right = lowerAmount(condition.right, type);
      // The smallest step is one paisa or one unit, so a > b means a >= b + 1.
      const plusOne = (amount: Expr): Expr => binary("add", amount, constant(type, 1n));
      switch (operator) {
        case ">=":
          return atLeast(left, right);
        case "<=":
          return atLeast(right, left);
        case ">":
          return atLeast(left, plusOne(right));
        case "<":
          return atLeast(right, plusOne(left));
        case "=":
          return { kind: "and", parts: [atLeast(left, right), atLeast(right, left)] };
      }
    }
  }
}

function lowerAmount(amount: CheckedAmount, type: "money" | "quantity"): Expr {
  switch (amount.kind) {
    case "constant":
      return constant(type, amount.value);
    case "cart":
      return variable("subtotal");
    case "quantity":
      return quantityOf(amount.product);
    case "sum":
      return binary("add", lowerAmount(amount.left, type), lowerAmount(amount.right, type));
  }
}

type BuyGet = Extract<Action, { kind: "buyGet" }>;

/** "buy X get Y free" works on groups of X + Y units. */
function groupSize({ buy, free }: BuyGet): Expr {
  return binary("add", constant("quantity", buy), constant("quantity", free));
}

// Pricing (section 6 of docs/semantics.md)

function lowerSteps(program: CheckedProgram): Step[] {
  const offersInStage = (stage: number): CheckedOffer[] =>
    program.offers.filter((offer) => stageOf(offer.action) === stage);

  const lines: Step[] = program.products.map(({ name, price }) => ({
    kind: "set",
    target: lineOf(name),
    value: binary("mul", quantityOf(name), constant("money", price)),
  }));
  const cart: Step = {
    kind: "set",
    target: "cart",
    value: sum(program.products.map(({ name }) => variable(lineOf(name)))),
  };
  const paid: Step = { kind: "set", target: "paid", value: variable("cart") };

  return [
    ...lines,
    ...offersInStage(1).flatMap((offer) => lowerProductOffer(offer, program)),
    cart,
    ...offersInStage(2).flatMap(lowerCartOffer),
    ...offersInStage(3).flatMap(lowerCartOffer),
    paid,
    ...offersInStage(4).flatMap(lowerCashback),
    ...lowerResults(offersInStage(4)),
  ];
}

/** Rule O1. */
function stageOf(action: Action): 1 | 2 | 3 | 4 {
  switch (action.kind) {
    case "percentOffProducts":
    case "moneyOffProducts":
    case "buyGet":
      return 1;
    case "percentOffCart":
      return 2;
    case "moneyOffCart":
      return 3;
    case "cashback":
    case "moneyCashback":
      return 4;
  }
}

const lineOf = (product: string): string => `line.${product}`;

/** Rule B1: one discount step for each product of the offer, in declaration order. */
function lowerProductOffer(offer: CheckedOffer, program: CheckedProgram): Step[] {
  const { action, cap, name } = offer;
  if (!("products" in action)) return [];

  const steps: Step[] = [];
  const earlierResults: Expr[] = [];
  /** What is left of a shared amount after the earlier lines have taken their part. */
  const remaining = (total: bigint): Expr =>
    earlierResults.reduce(
      (left, taken) => binary("sub", left, taken),
      constant("money", total),
    );

  for (const product of program.products) {
    if (!action.products.includes(product.name)) continue;
    const line = lineOf(product.name);

    let amount: Expr;
    switch (action.kind) {
      case "percentOffProducts":
        amount = binary("percentOf", variable(line), constant("percent", action.percent));
        if (cap !== null) amount = binary("min", amount, remaining(cap));
        break;
      case "moneyOffProducts":
        amount = remaining(action.amount);
        break;
      case "buyGet": {
        const groups = binary("div", quantityOf(product.name), groupSize(action));
        const freeUnits = binary("mul", groups, constant("quantity", action.free));
        amount = binary("mul", freeUnits, constant("money", product.price));
        break;
      }
    }

    const result = `discount.${name}.${product.name}`;
    steps.push({ kind: "discount", offer: name, from: line, amount, result });
    earlierResults.push(variable(result));
  }
  return steps;
}

/** Rules B3 and B4. */
function lowerCartOffer({ name, action, cap }: CheckedOffer): Step[] {
  let amount: Expr;
  if (action.kind === "percentOffCart") {
    amount = percentWithCap("cart", action.percent, cap);
  } else if (action.kind === "moneyOffCart") {
    amount = constant("money", action.amount);
  } else {
    return [];
  }
  return [{ kind: "discount", offer: name, from: "cart", amount, result: `discount.${name}` }];
}

const cashbackOf = (offer: string): string => `cashback.${offer}`;

/** Rule B6. */
function lowerCashback({ name, action, cap }: CheckedOffer): Step[] {
  if (!("funder" in action)) return [];
  const amount =
    action.kind === "cashback"
      ? percentWithCap("paid", action.percent, cap)
      : binary("min", constant("money", action.amount), variable("paid"));
  return [
    { kind: "cashback", offer: name, funder: action.funder, amount, result: cashbackOf(name) },
  ];
}

function percentWithCap(base: string, percent: bigint, cap: bigint | null): Expr {
  const amount = binary("percentOf", variable(base), constant("percent", percent));
  return cap === null ? amount : binary("min", amount, constant("money", cap));
}

/** Rules R2 and R3. */
function lowerResults(cashbackOffers: CheckedOffer[]): Step[] {
  const fundedBy = (funder: string): Expr =>
    sum(
      cashbackOffers
        .filter(({ action }) => "funder" in action && action.funder === funder)
        .map(({ name }) => variable(cashbackOf(name))),
    );
  const set = (target: string, value: Expr): Step => ({ kind: "set", target, value });
  const shopKeeps = binary("sub", variable("paid"), variable("shopCashback"));
  return [
    set("shopCashback", fundedBy("shop")),
    set("partnerCashback", fundedBy("partner")),
    set("profit", binary("sub", shopKeeps, variable("totalCost"))),
    set("customerCost", binary("sub", shopKeeps, variable("partnerCashback"))),
  ];
}
