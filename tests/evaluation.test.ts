import { readdirSync, readFileSync } from "node:fs";
import { afterAll, expect, test } from "vitest";
import type { Label } from "../evaluation/label.ts";
import { bruteForce } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import { formatMoney, money } from "../src/semantics/values.ts";
import { verify } from "../src/verifier/verify.ts";
import { closeZ3 } from "../src/verifier/z3.ts";

afterAll(closeZ3);

const folder = new URL("../evaluation/", import.meta.url);
const labels = JSON.parse(readFileSync(new URL("labels.json", folder), "utf8")) as Record<string, Label>;

test("there are 10 safe and 10 unsafe programs", () => {
  const programs = readdirSync(new URL("programs/", folder)).map((file) => file.replace(".offer", ""));
  expect(Object.keys(labels).sort()).toEqual(programs.sort());
  const verdicts = Object.values(labels).map(({ verdict }) => verdict);
  expect(verdicts.filter((verdict) => verdict === "SAFE")).toHaveLength(10);
  expect(verdicts.filter((verdict) => verdict === "UNSAFE")).toHaveLength(10);
});

test.each(Object.entries(labels))("%s: label, brute force and verifier agree", async (name, label) => {
  const source = readFileSync(new URL(`programs/${name}.offer`, folder), "utf8");
  const { checked, optimized } = compile(source);
  const expected = bruteForce(checked!);
  expect([expected.verdict, formatMoney(money(expected.worst.profit))]).toEqual([
    label.verdict, label.lowestProfit,
  ]);
  const result = await verify(optimized!.ir);
  const order = result.verdict === "UNSAFE" ? result.order : result.verdict === "SAFE" ? result.lowest : null;
  expect([result.verdict, order?.profit]).toEqual([expected.verdict, expected.worst.profit]);
});
