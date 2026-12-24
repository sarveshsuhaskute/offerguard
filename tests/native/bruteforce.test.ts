// Runs the generated machine code on this computer and compares it with brute force.
import { describe, expect, test } from "vitest";
import {
  allCarts, allowedCombinations, importantDays, priceOrder,
} from "../../src/bruteforce/bruteforce.ts";
import { compile } from "../../src/compile.ts";
import { VALUE_REGISTERS } from "../../src/native/arm64.ts";
import { RESULTS } from "../../src/native/lower.ts";
import { canRunNative, runNative, type NativeCall } from "../support/nativeRunner.ts";
import { randomProgram } from "../support/randomProgram.ts";

/** Checks every cart, important day and allowed combination of each program. */
function compareWithBruteForce(sources: string[], registers: readonly string[]) {
  const calls: NativeCall[] = [];
  const expected: { results: bigint[]; source: string }[] = [];

  const programs = sources.map((source, program) => {
    const { checked, optimized } = compile(source);
    const { ir } = optimized!;
    const bitOf = (offer: string): bigint => {
      const position = ir.offers.findIndex(({ name }) => name === offer);
      if (position === -1) throw new Error(`${offer} was removed, but it can apply:\n${source}`);
      return 1n << BigInt(position);
    };
    const maskOf = (offers: string[]): bigint =>
      offers.reduce((mask, offer) => mask + bitOf(offer), 0n);

    for (const cart of allCarts(checked!)) {
      const quantities = checked!.products.map(({ name }) => cart.get(name)!);
      for (const day of importantDays(checked!)) {
        const combinations = allowedCombinations(checked!, cart, day);
        // An offer is eligible exactly if it is allowed on its own.
        const alone = combinations.filter(({ length }) => length === 1).map(([offer]) => offer!.name);
        calls.push({ kind: "eligible", program, quantities, day });
        expected.push({ results: [maskOf(alone)], source });

        for (const offers of combinations) {
          const order = priceOrder(checked!, cart, offers);
          calls.push({ kind: "price", program, quantities, used: maskOf(order.offers) });
          expected.push({ results: RESULTS.map((name) => order[name]), source });
        }
      }
    }
    return ir;
  });

  const actual = runNative(programs, calls, registers);
  expect(actual).toHaveLength(calls.length);
  const wrong = actual.findIndex((results, i) => String(results) !== String(expected[i]!.results));
  if (wrong !== -1) {
    throw new Error(
      `native ${calls[wrong]!.kind} gives ${actual[wrong]}, but brute force says ` +
        `${expected[wrong]!.results}\n${expected[wrong]!.source}`,
    );
  }
  return calls.length;
}

const sourcesFrom = (firstSeed: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) =>
    randomProgram(firstSeed + i, { maxProducts: 3, maxOffers: 5, maxQuantity: 3 }),
  );

describe.runIf(canRunNative)("machine code against brute force", () => {
  test("300 random programs, with all 13 registers", () => {
    const calls = compareWithBruteForce(sourcesFrom(50_000, 300), VALUE_REGISTERS);
    console.log(`${calls} native calls agree with brute force`);
    expect(calls).toBeGreaterThan(20_000);
  });

  // With so few registers, most values must live on the stack.
  test.each([1, 2, 4])("100 random programs, with only %i registers", (count) => {
    compareWithBruteForce(sourcesFrom(60_000, 100), VALUE_REGISTERS.slice(0, count));
  });
});
