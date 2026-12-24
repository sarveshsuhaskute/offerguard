// Phase 6, part 1: translates the IR into Z3 integer constraints.
//
// The quantities, the date and "is this offer used?" are unknowns. Every IR variable, such
// as `profit`, becomes a formula over these unknowns. Z3 can then search all carts, dates
// and combinations at once, without trying them one by one.
import type { Arith, Bool } from "z3-solver";
import { comparisonsIn, type Expr, type IrProgram, type Operator, type Test } from "../ir/ir.ts";
import type { Z3Context } from "./z3.ts";

export type IntExpr = Arith<"offerguard">;
export type BoolExpr = Bool<"offerguard">;

export interface Translation {
  /** The unknowns. */
  quantities: Map<string, IntExpr>;
  used: Map<string, BoolExpr>;
  day: IntExpr;
  /** True exactly for non-empty carts within the limits and allowed combinations. */
  constraints: BoolExpr[];
  /** Formulas for the values we ask about. */
  profit: IntExpr;
  units: IntExpr;
}

export function translate(ir: IrProgram, z3: Z3Context): Translation {
  return new Translator(ir, z3).run();
}

class Translator {
  private readonly ir: IrProgram;
  private readonly z3: Z3Context;
  private readonly quantities: Map<string, IntExpr>;
  private readonly used: Map<string, BoolExpr>;
  private readonly day: IntExpr;
  /** The current formula of each IR variable. Changing a variable replaces its formula. */
  private readonly variables = new Map<string, IntExpr>();

  constructor(ir: IrProgram, z3: Z3Context) {
    this.ir = ir;
    this.z3 = z3;
    this.quantities = new Map(
      ir.products.map(({ name }) => [name, z3.Int.const(`quantity.${name}`)]),
    );
    this.used = new Map(ir.offers.map(({ name }) => [name, z3.Bool.const(`used.${name}`)]));
    this.day = z3.Int.const("day");
  }

  run(): Translation {
    this.translateSteps();
    const units = this.sum([...this.quantities.values()]);
    return {
      quantities: this.quantities,
      used: this.used,
      day: this.day,
      constraints: [
        ...this.cartLimits(units),
        ...this.dayLimits(),
        ...this.eligibility(),
        ...this.combinationRules(),
      ],
      profit: this.variable("profit"),
      units,
    };
  }

  // Pricing steps

  private translateSteps(): void {
    const { If } = this.z3;
    for (const step of [...this.ir.setup, ...this.ir.steps]) {
      if (step.kind === "set") {
        this.variables.set(step.target, this.expression(step.value));
        continue;
      }
      let amount = this.expression(step.amount);
      if (step.kind === "discount") {
        amount = this.min(amount, this.variable(step.from));
      }
      const result = If(this.isUsed(step.offer), amount, this.number(0n)) as IntExpr;
      if (step.kind === "discount") {
        this.variables.set(step.from, this.variable(step.from).sub(result));
      }
      this.variables.set(step.result, result);
    }
  }

  private expression(expr: Expr): IntExpr {
    switch (expr.kind) {
      case "const":
        return this.number(expr.value);
      case "quantity":
        return this.quantities.get(expr.product)!;
      case "day":
        return this.day;
      case "var":
        return this.variable(expr.name);
      case "binary":
        return this.operation(expr.op, this.expression(expr.left), this.expression(expr.right));
    }
  }

  /**
   * Every multiplication and division has a constant on one side, so the formulas stay
   * linear. Z3 is good at linear integer arithmetic. Its `div` rounds down here, because
   * no value that we divide is negative and every divisor is above zero.
   */
  private operation(op: Operator, left: IntExpr, right: IntExpr): IntExpr {
    switch (op) {
      case "add":
        return left.add(right);
      case "sub":
        return left.sub(right);
      case "mul":
        return left.mul(right);
      case "div":
        return left.div(right);
      case "min":
        return this.min(left, right);
      case "percentOf":
        return left.mul(right).div(this.number(100n));
    }
  }

  // Constraints

  /** Rules P3 and P5. */
  private cartLimits(units: IntExpr): BoolExpr[] {
    const limits = [...this.quantities.values()].flatMap((quantity) => [
      quantity.ge(0),
      quantity.le(this.number(this.ir.quantityLimit)),
    ]);
    return [...limits, units.ge(1)];
  }

  /**
   * Keeps the day between the first and the last date in the program. This loses nothing,
   * because offers that share a day also share one of the dates written in the program
   * (see docs/checking.md). It only keeps the reported date sensible.
   */
  private dayLimits(): BoolExpr[] {
    const days = this.ir.conditions
      .flatMap(({ test }) => comparisonsIn(test).flatMap(({ left, right }) => [left, right]))
      .flatMap((expr) => (expr.kind === "const" && expr.type === "day" ? [expr.value] : []));
    const [first, ...others] = days;
    if (first === undefined) return [];
    const earliest = others.reduce((a, b) => (a < b ? a : b), first);
    const latest = others.reduce((a, b) => (a > b ? a : b), first);
    return [this.day.ge(this.number(earliest)), this.day.le(this.number(latest))];
  }

  /** Rule C1: if an offer is used, all of its conditions are true. */
  private eligibility(): BoolExpr[] {
    const conditions = new Map(this.ir.conditions.map(({ id, test }) => [id, this.condition(test)]));
    return this.ir.offers.flatMap(({ name, conditions: ids }) =>
      ids.map((id) => this.z3.Implies(this.isUsed(name), conditions.get(id)!)),
    );
  }

  private condition(test: Test): BoolExpr {
    switch (test.kind) {
      case "atLeast":
        return this.expression(test.left).ge(this.expression(test.right));
      case "and":
        return this.z3.And(...test.parts.map((part) => this.condition(part)));
      case "or":
        return this.z3.Or(...test.parts.map((part) => this.condition(part)));
      case "not":
        return this.z3.Not(this.condition(test.part));
    }
  }

  /** Rules C2 and C3. */
  private combinationRules(): BoolExpr[] {
    const { And, If, Not } = this.z3;
    const conflicts = this.ir.conflicts.map(([first, second]) =>
      Not(And(this.isUsed(first), this.isUsed(second))),
    );
    const coupons = this.ir.offers
      .filter(({ isCoupon }) => isCoupon)
      .map(({ name }) => If(this.isUsed(name), this.number(1n), this.number(0n)) as IntExpr);
    return [...conflicts, this.sum(coupons).le(this.number(this.ir.couponLimit))];
  }

  // Helpers

  private number(value: bigint): IntExpr {
    return this.z3.Int.val(value);
  }

  private variable(name: string): IntExpr {
    const formula = this.variables.get(name);
    if (formula === undefined) throw new Error(`${name} is used before it is set`);
    return formula;
  }

  private isUsed(offer: string): BoolExpr {
    return this.used.get(offer)!;
  }

  private min(a: IntExpr, b: IntExpr): IntExpr {
    return this.z3.If(a.le(b), a, b) as IntExpr;
  }

  private sum(values: IntExpr[]): IntExpr {
    return values.reduce((total, value) => total.add(value), this.number(0n));
  }
}
