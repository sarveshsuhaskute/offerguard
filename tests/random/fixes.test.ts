// Suggests fixes for random unsafe programs and lets brute force check every one of them.
import { afterAll, expect, test } from "vitest";
import { bruteForce } from "../../src/bruteforce/bruteforce.ts";
import { compile } from "../../src/compile.ts";
import { suggestFixes } from "../../src/fixes/suggest.ts";
import { verify } from "../../src/verifier/verify.ts";
import { closeZ3 } from "../../src/verifier/z3.ts";
import { randomProgram } from "../support/randomProgram.ts";

afterAll(closeZ3);

test("every fix for 60 random unsafe programs is safe", { timeout: 120_000 }, async () => {
  let programs = 0;
  let programsWithFix = 0;
  let fixCount = 0;
  for (let seed = 30_000; programs < 60; seed++) {
    const source = randomProgram(seed, { maxProducts: 2, maxOffers: 4, maxQuantity: 3 });
    const result = await verify(compile(source).optimized!.ir);
    // Losses that no offer caused cannot be fixed by changing an offer.
    if (result.verdict !== "UNSAFE" || result.order.offers.length === 0) continue;
    programs += 1;

    const { fixes, isComplete } = await suggestFixes(source, result.order);
    expect(isComplete).toBe(true);
    if (fixes.length > 0) programsWithFix += 1;
    for (const fix of fixes) {
      fixCount += 1;
      const { verdict, worst } = bruteForce(compile(fix.source).checked!);
      expect([verdict, worst.profit], fix.source).toEqual(["SAFE", fix.lowestProfit]);
    }
  }
  console.log(`${programsWithFix} of ${programs} programs got a fix, ${fixCount} fixes in total`);
  expect(programsWithFix).toBeGreaterThan(10);
});
