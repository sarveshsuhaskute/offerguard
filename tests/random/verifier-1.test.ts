// Part 1 of 4. Vitest runs test files in parallel, so splitting the 600 programs saves time.
import { afterAll, expect, test } from "vitest";
import { closeZ3 } from "../../src/verifier/z3.ts";
import { compareVerifier } from "../support/compareVerifier.ts";

afterAll(closeZ3);

test("the verifier agrees with brute force on 150 random programs", { timeout: 120_000 }, async () => {
  const { safe, unsafe, mismatches } = await compareVerifier(0, 150);
  console.log(`seeds 0 to 149: ${safe} safe, ${unsafe} unsafe, ${mismatches.length} mismatches`);
  expect(mismatches).toEqual([]);
  expect(safe).toBeGreaterThan(20);
  expect(unsafe).toBeGreaterThan(20);
});
