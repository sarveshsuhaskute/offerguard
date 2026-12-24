// Translates the IR into two functions of three-address code:
//
//   eligible(quantities, day)          returns a number with one bit for each eligible offer
//   price(quantities, used, results)   runs the pricing steps with the offers in `used`
//
// The IR says "if this offer is used" and "a and b". Here both become jumps between blocks.
import type { Expr, IrProgram, Step, Test } from "../ir/ir.ts";
import {
  number, register, type BinaryOperation, type Block, type Instruction, type Operand,
  type Register, type TacFunction, type Terminator,
} from "./tac.ts";

/** The results of `price`, in the order in which they are stored. */
export const RESULTS = [
  "subtotal", "paid", "shopCashback", "partnerCashback", "totalCost", "profit", "customerCost",
] as const;

export function lowerToTac(ir: IrProgram): { eligible: TacFunction; price: TacFunction } {
  return {
    eligible: new FunctionBuilder(ir).buildEligible(),
    price: new FunctionBuilder(ir).buildPrice(),
  };
}

class FunctionBuilder {
  private readonly ir: IrProgram;
  private readonly blocks: Block[] = [];
  /** The block that is being filled. */
  private label = "start";
  private instructions: Instruction[] = [];
  private registerCount = 0;
  private labelCount = 0;
  /** Each IR variable has one register, which can be written several times. */
  private readonly variables = new Map<string, Register>();

  constructor(ir: IrProgram) {
    this.ir = ir;
  }

  buildPrice(): TacFunction {
    for (const step of [...this.ir.setup, ...this.ir.steps]) this.lowerStep(step);
    RESULTS.forEach((name, index) => {
      this.emit({ op: "storeResult", index, value: register(this.variables.get(name)!) });
    });
    this.endBlock({ op: "return", value: null });
    return { name: "price", blocks: this.blocks };
  }

  buildEligible(): TacFunction {
    for (const step of this.ir.setup) this.lowerStep(step);
    const tests = new Map(this.ir.conditions.map(({ id, test }) => [id, test]));
    const eligible = this.newRegister();
    this.emit({ op: "copy", target: eligible, value: number(0n) });

    this.ir.offers.forEach(({ conditions }, i) => {
      const add = this.newLabel();
      const next = this.newLabel();
      // An offer needs all of its conditions, so together they are one big "and".
      this.branch({ kind: "and", parts: conditions.map((id) => tests.get(id)!) }, add, next);
      this.startBlock(add);
      this.emit({
        op: "add", target: eligible, left: register(eligible), right: number(1n << BigInt(i)),
      });
      this.endBlock({ op: "jump", to: next });
      this.startBlock(next);
    });
    this.endBlock({ op: "return", value: register(eligible) });
    return { name: "eligible", blocks: this.blocks };
  }

  // Steps

  private lowerStep(step: Step): void {
    if (step.kind === "set") {
      this.assign(step.target, this.expression(step.value));
      return;
    }
    const used = this.newLabel();
    const notUsed = this.newLabel();
    const next = this.newLabel();
    const offer = this.ir.offers.findIndex(({ name }) => name === step.offer);
    this.endBlock({ op: "branchIfUsed", offer, yes: used, no: notUsed });

    this.startBlock(used);
    let amount = this.expression(step.amount);
    if (step.kind === "discount") {
      const from = register(this.variables.get(step.from)!);
      amount = this.calculate("min", amount, from);
      this.assign(step.from, this.calculate("sub", from, amount));
    }
    this.assign(step.result, amount);
    this.endBlock({ op: "jump", to: next });

    this.startBlock(notUsed);
    this.assign(step.result, number(0n));
    this.endBlock({ op: "jump", to: next });
    this.startBlock(next);
  }

  private assign(variable: string, value: Operand): void {
    let target = this.variables.get(variable);
    if (target === undefined) {
      target = this.newRegister();
      this.variables.set(variable, target);
    }
    this.emit({ op: "copy", target, value });
  }

  // Conditions

  /**
   * Ends the block with jumps to `yes` or `no`. This is short-circuit evaluation: in
   * "a and b", b is never calculated if a is false. No register ever holds true or false.
   */
  private branch(test: Test, yes: string, no: string): void {
    switch (test.kind) {
      case "atLeast": {
        const left = this.expression(test.left);
        const right = this.expression(test.right);
        this.endBlock({ op: "branchAtLeast", left, right, yes, no });
        return;
      }
      case "not":
        this.branch(test.part, no, yes);
        return;
      case "and":
      case "or": {
        const last = test.parts.at(-1);
        if (last === undefined) {
          this.endBlock({ op: "jump", to: test.kind === "and" ? yes : no });
          return;
        }
        for (const part of test.parts.slice(0, -1)) {
          const next = this.newLabel();
          if (test.kind === "and") this.branch(part, next, no);
          else this.branch(part, yes, next);
          this.startBlock(next);
        }
        this.branch(last, yes, no);
      }
    }
  }

  // Expressions

  private expression(expr: Expr): Operand {
    switch (expr.kind) {
      case "const":
        return number(expr.value);
      case "quantity": {
        const target = this.newRegister();
        const product = this.ir.products.findIndex(({ name }) => name === expr.product);
        this.emit({ op: "loadQuantity", target, product });
        return register(target);
      }
      case "day": {
        const target = this.newRegister();
        this.emit({ op: "loadDay", target });
        return register(target);
      }
      case "var":
        return register(this.variables.get(expr.name)!);
      case "binary": {
        const left = this.expression(expr.left);
        const right = this.expression(expr.right);
        if (expr.op !== "percentOf") return this.calculate(expr.op, left, right);
        return this.calculate("div", this.calculate("mul", left, right), number(100n));
      }
    }
  }

  private calculate(op: BinaryOperation, left: Operand, right: Operand): Operand {
    const target = this.newRegister();
    this.emit({ op, target, left, right });
    return register(target);
  }

  // Blocks

  private emit(instruction: Instruction): void {
    this.instructions.push(instruction);
  }

  private endBlock(terminator: Terminator): void {
    this.blocks.push({ label: this.label, instructions: this.instructions, terminator });
    this.instructions = [];
  }

  private startBlock(label: string): void {
    this.label = label;
  }

  private newRegister(): Register {
    return this.registerCount++;
  }

  private newLabel(): string {
    return `b${++this.labelCount}`;
  }
}
