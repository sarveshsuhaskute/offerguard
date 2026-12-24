// Tests each analysis of the native back end on small code written by hand.
import { describe, expect, test } from "vitest";
import { compile } from "../../src/compile.ts";
import { allocateRegisters, buildGraph } from "../../src/native/allocate.ts";
import { generateFunction, VALUE_REGISTERS } from "../../src/native/arm64.ts";
import { countInstructions, improve } from "../../src/native/improve.ts";
import { findLiveOut } from "../../src/native/liveness.ts";
import { lowerToTac } from "../../src/native/lower.ts";
import { generateNative } from "../../src/native/native.ts";
import {
  number, printTac, register, type Block, type TacFunction,
} from "../../src/native/tac.ts";
import { randomProgram } from "../support/randomProgram.ts";

const v = register;
const functionOf = (...blocks: Block[]): TacFunction => ({ name: "f", blocks });

describe("liveness", () => {
  test("a value read after a branch is live on both ways to it", () => {
    // v0 is read only at the end. v1 is written on one way and read at the end.
    const code = functionOf(
      {
        label: "start",
        instructions: [
          { op: "loadQuantity", target: 0, product: 0 },
          { op: "copy", target: 1, value: number(0n) },
        ],
        terminator: { op: "branchIfUsed", offer: 0, yes: "yes", no: "end" },
      },
      {
        label: "yes",
        instructions: [{ op: "copy", target: 1, value: number(5n) }],
        terminator: { op: "jump", to: "end" },
      },
      {
        label: "end",
        instructions: [{ op: "add", target: 2, left: v(0), right: v(1) }],
        terminator: { op: "return", value: v(2) },
      },
    );
    const liveOut = findLiveOut(code);
    expect(liveOut.get("start")).toEqual(new Set([0, 1]));
    expect(liveOut.get("yes")).toEqual(new Set([0, 1]));
    expect(liveOut.get("end")).toEqual(new Set());
  });
});

describe("improving", () => {
  /** Improves one block that returns v9, and prints its instructions. */
  const improved = (instructions: Block["instructions"], result = 9): string[] => {
    const code = improve(
      functionOf({ label: "start", instructions, terminator: { op: "return", value: v(result) } }),
    );
    return printTac(code).split("\n").slice(2).map((line) => line.trim());
  };

  test("the same calculation is done once, also with its sides swapped", () => {
    expect(
      improved([
        { op: "loadQuantity", target: 0, product: 0 },
        { op: "loadQuantity", target: 1, product: 1 },
        { op: "add", target: 2, left: v(0), right: v(1) },
        { op: "add", target: 3, left: v(1), right: v(0) },
        { op: "mul", target: 9, left: v(2), right: v(3) },
      ]),
    ).toEqual(["v0 = quantity[0]", "v1 = quantity[1]", "v2 = add v0, v1", "v9 = mul v2, v2", "return v9"]);
  });

  test("a - b and b - a are different", () => {
    const lines = improved([
      { op: "loadQuantity", target: 0, product: 0 },
      { op: "loadQuantity", target: 1, product: 1 },
      { op: "sub", target: 2, left: v(0), right: v(1) },
      { op: "sub", target: 3, left: v(1), right: v(0) },
      { op: "mul", target: 9, left: v(2), right: v(3) },
    ]);
    expect(lines).toHaveLength(6);
  });

  test("a value is not reused after its operand has changed", () => {
    expect(
      improved([
        { op: "loadQuantity", target: 0, product: 0 },
        { op: "mul", target: 1, left: v(0), right: number(7n) },
        { op: "loadQuantity", target: 0, product: 1 },
        { op: "mul", target: 2, left: v(0), right: number(7n) },
        { op: "sub", target: 9, left: v(1), right: v(2) },
      ]).filter((line) => line.includes("mul")),
    ).toHaveLength(2);
  });

  test("results that nobody reads disappear, with everything that fed them", () => {
    expect(
      improved([
        { op: "loadQuantity", target: 0, product: 0 },
        { op: "mul", target: 1, left: v(0), right: number(3n) },
        { op: "add", target: 2, left: v(1), right: number(1n) },
        { op: "copy", target: 9, value: number(4n) },
      ]),
    ).toEqual(["return 4"]);
  });

  test("offers without conditions leave a single block", () => {
    const { optimized } = compile(`
      shop "S" { limit quantity 5 per product }
      product tea { price 100 cost 60 }
      offer A { type automatic give 5% off cart }
      offer B { type coupon give 5 off cart }`);
    expect(printTac(improve(lowerToTac(optimized!.ir).eligible))).toBe(
      "function eligible\nstart:\n  return 3",
    );
  });
});

describe("register allocation", () => {
  const programs = Array.from({ length: 60 }, (_, i) =>
    compile(randomProgram(70_000 + i, { maxProducts: 4, maxOffers: 6, maxQuantity: 3 })),
  );

  test.each([1, 3, 13])("values that are needed together never share a place (%i registers)", (count) => {
    let spilled = 0;
    for (const { optimized } of programs) {
      const { eligible, price } = lowerToTac(optimized!.ir);
      for (const code of [eligible, improve(eligible), price, improve(price)]) {
        const { graph } = buildGraph(code);
        const { places, stackSlots } = allocateRegisters(code, VALUE_REGISTERS.slice(0, count));
        spilled += stackSlots;
        for (const [id, neighbors] of graph) {
          for (const neighbor of neighbors) {
            expect(places.get(id)).not.toEqual(places.get(neighbor));
          }
        }
      }
    }
    if (count === 1) expect(spilled).toBeGreaterThan(100);
  });

  test("improving makes the code shorter", () => {
    const total = (improving: boolean): number =>
      programs
        .map(({ optimized }) => lowerToTac(optimized!.ir).price)
        .reduce((sum, code) => sum + countInstructions(improving ? improve(code) : code), 0);
    const [before, after] = [total(false), total(true)];
    console.log(`60 random programs: ${before} instructions before improving, ${after} after`);
    expect(after).toBeLessThan(before * 0.8);
  });
});

describe("instruction selection", () => {
  const assemblyOf = (instructions: Block["instructions"]): string =>
    generateFunction(
      functionOf({ label: "start", instructions, terminator: { op: "return", value: v(1) } }),
      "f",
    );
  const calculate = (op: "add" | "mul" | "div", constant: bigint): string =>
    assemblyOf([
      { op: "loadQuantity", target: 0, product: 0 },
      { op, target: 1, left: v(0), right: number(constant) },
    ]);

  test("powers of two use shifts, and other factors use mul and udiv", () => {
    expect(calculate("mul", 8n)).toMatch(/lsl x\d+, x\d+, #3/);
    expect(calculate("div", 4n)).toMatch(/lsr x\d+, x\d+, #2/);
    expect(calculate("mul", 7n)).toMatch(/ mul /);
    expect(calculate("div", 100n)).toMatch(/ udiv /);
  });

  test("small constants go inside the instruction, and large ones into a register", () => {
    expect(calculate("add", 4095n)).toMatch(/add x\d+, x\d+, #4095/);
    expect(calculate("add", 100_000n)).toMatch(/movz x17, #34464, lsl #0\n {2}movk x17, #1, lsl #16/);
  });
});

describe("limits", () => {
  const native = (price: string, limit: string, offer = "") =>
    generateNative(
      compile(`shop "S" { limit quantity ${limit} per product }
        product tea { price ${price} cost 1 } ${offer}`).optimized!.ir,
    );

  test("amounts that might not fit into 64 bits are refused", () => {
    expect(() => native("1000", "5")).not.toThrow();
    expect(() => native("1000000000000", "1000000")).toThrow("too large for 64-bit");
    // The price fits, but the price times 100 percent does not.
    const large = "9000000000000000";
    expect(() => native(large, "1")).not.toThrow();
    expect(() => native(large, "1", "offer A { type automatic give 99% off cart }")).toThrow(
      "too large for 64-bit",
    );
  });
});
