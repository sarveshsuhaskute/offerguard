// Compares the Z3 verifier with the brute-force checker on random programs.
import { bruteForce, priceOrder } from "../../src/bruteforce/bruteforce.ts";
import { compile } from "../../src/compile.ts";
import { verify } from "../../src/verifier/verify.ts";
import { randomProgram } from "./randomProgram.ts";

export interface Comparison {
  safe: number;
  unsafe: number;
  /** A description of each difference, with the program that caused it. */
  mismatches: string[];
}

/**
 * For UNSAFE programs, `verify` also replays the order through the generated checkout and
 * throws an error if a single paisa is different.
 */
export async function compareVerifier(firstSeed: number, count: number): Promise<Comparison> {
  const comparison: Comparison = { safe: 0, unsafe: 0, mismatches: [] };
  for (let seed = firstSeed; seed < firstSeed + count; seed++) {
    const source = randomProgram(seed, { maxProducts: 3, maxOffers: 5, maxQuantity: 3 });
    const { checked, optimized } = compile(source);
    if (checked === null || optimized === null) throw new Error(`Seed ${seed} is not a valid program`);

    const expected = bruteForce(checked);
    const actual = await verify(optimized.ir);
    const order =
      actual.verdict === "SAFE" ? actual.lowest : actual.verdict === "UNSAFE" ? actual.order : null;

    const differences: string[] = [];
    const compare = (what: string, a: unknown, b: unknown): void => {
      if (a !== b) differences.push(`${what} is ${String(a)}, but brute force says ${String(b)}`);
    };
    compare("verdict", actual.verdict, expected.verdict);
    compare("lowest profit", order?.profit, expected.worst.profit);
    compare("units", order && countUnits(order.cart), countUnits(expected.worst.cart));
    if (order !== null) {
      // The order itself must also have this profit when brute force prices it.
      const names = new Set(order.offers.map(({ name }) => name));
      const offers = checked.offers.filter(({ name }) => names.has(name));
      compare("profit of the order", order.profit, priceOrder(checked, order.cart, offers).profit);
    }

    if (expected.verdict === "SAFE") comparison.safe += 1;
    else comparison.unsafe += 1;
    if (differences.length > 0) {
      comparison.mismatches.push(`seed ${seed}: ${differences.join("; ")}\n${source}`);
    }
  }
  return comparison;
}

function countUnits(cart: ReadonlyMap<string, bigint>): bigint {
  return [...cart.values()].reduce((total, units) => total + units, 0n);
}
