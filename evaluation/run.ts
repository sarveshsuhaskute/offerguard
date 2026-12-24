// Measures the verifier and writes docs/evaluation.md. Every number in that file comes from
// one run of this script. Usage: npm run evaluation
import { readFileSync, writeFileSync } from "node:fs";
import { cpus, loadavg, platform, release } from "node:os";
import { bruteForce } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import { formatMoney, money } from "../src/semantics/values.ts";
import { verify } from "../src/verifier/verify.ts";
import { closeZ3 } from "../src/verifier/z3.ts";
import { shopOfSize } from "./growth.ts";
import type { Label } from "./label.ts";

const REPEATS = 7;
const GROWTH_REPEATS = 3;
const VARIANTS = [1, 2, 3];
const TIME_LIMIT = { timeoutMilliseconds: 60_000 };
/** Brute force is measured only up to this many carts, because it soon takes too long. */
const MAX_BRUTE_FORCE_CARTS = 300_000;

const here = (path: string): URL => new URL(path, import.meta.url);

function compileCorrect(source: string) {
  const { checked, optimized } = compile(source);
  if (checked === null || optimized === null) throw new Error(`Not a valid program:\n${source}`);
  return { checked, ir: optimized.ir };
}

function median(values: number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
}

const inMilliseconds = (value: number): string => `${Math.round(value)}`;
const inSeconds = (milliseconds: number): string => (milliseconds / 1000).toFixed(2);

function table(header: string[], rows: string[][]): string {
  const line = (cells: string[]): string => `| ${cells.join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join("\n");
}

// Part 1: are the answers right?

async function measurePrograms() {
  const labels = JSON.parse(readFileSync(here("labels.json"), "utf8")) as Record<string, Label>;
  const rows: string[][] = [];
  const fastest: number[] = [];
  let correct = 0;
  for (const [name, label] of Object.entries(labels)) {
    const { ir } = compileCorrect(readFileSync(here(`programs/${name}.offer`), "utf8"));
    const runs = [];
    for (let i = 0; i < REPEATS; i++) runs.push(await verify(ir, TIME_LIMIT));

    const result = runs[0]!;
    const order = result.verdict === "SAFE" ? result.lowest : result.verdict === "UNSAFE" ? result.order : null;
    const profit = order === null ? "not found" : formatMoney(money(order.profit));
    const units = order === null ? 0 : [...order.cart.values()].reduce((sum, n) => sum + Number(n), 0);
    const isCorrect =
      runs.every(({ verdict }) => verdict === label.verdict) &&
      profit === label.lowestProfit &&
      units === label.units;
    if (isCorrect) correct += 1;

    const times = runs.map(({ milliseconds }) => milliseconds);
    fastest.push(Math.min(...times));
    rows.push([
      name, String(ir.products.length), String(ir.offers.length), label.verdict, result.verdict,
      profit, isCorrect ? "yes" : "**no**", inMilliseconds(Math.min(...times)),
      inMilliseconds(median(times)),
    ]);
    console.log(rows.at(-1)!.join("  "));
  }
  const safe = Object.values(labels).filter(({ verdict }) => verdict === "SAFE").length;
  return { rows, fastest, correct, safe, total: rows.length };
}

// Part 2: how does the time grow?

async function measureSize(products: number, offers: number): Promise<string[]> {
  const solver: number[] = [];
  const brute: number[] = [];
  const carts = 6 ** products - 1;
  let unknown = 0;
  let mismatches = 0;
  for (const variant of VARIANTS) {
    const { checked, ir } = compileCorrect(shopOfSize(products, offers, variant));
    const runs = [];
    for (let i = 0; i < GROWTH_REPEATS; i++) runs.push(await verify(ir, TIME_LIMIT));
    const result = runs[0]!;
    solver.push(Math.min(...runs.map(({ milliseconds }) => milliseconds)));
    if (result.verdict === "UNKNOWN") unknown += 1;
    if (carts <= MAX_BRUTE_FORCE_CARTS) {
      // Both methods are timed in the same way, so that the comparison is fair.
      const times = [];
      for (let i = 0; i < GROWTH_REPEATS; i++) {
        const start = performance.now();
        const { verdict } = bruteForce(checked);
        times.push(performance.now() - start);
        if (verdict !== result.verdict) mismatches += 1;
      }
      brute.push(Math.min(...times));
    }
  }
  if (mismatches > 0) throw new Error("The verifier and brute force disagree");
  const row = [
    String(products), String(offers), carts.toLocaleString("en-US"),
    inSeconds(median(solver)), inSeconds(Math.max(...solver)), String(unknown),
    brute.length > 0 ? inSeconds(median(brute)) : "not run",
  ];
  console.log(row.join("  "));
  return row;
}

async function measureSizes(sizes: [number, number][]): Promise<string[][]> {
  const rows: string[][] = [];
  for (const [products, offers] of sizes) rows.push(await measureSize(products, offers));
  return rows;
}

const loadBefore = loadavg()[0]!;
await verify(compileCorrect(shopOfSize(1, 1, 1)).ir); // Starts Z3, which is not measured.

const programs = await measurePrograms();
console.log("\nproducts  offers  carts  median s  slowest s  unknown  brute force s");
const byProducts = await measureSizes([1, 2, 3, 4, 5, 6, 7, 8].map((count) => [count, 5]));
const byOffers = await measureSizes([0, 2, 4, 6, 8, 10, 12].map((count) => [3, count]));
await closeZ3();

const growthHeader = [
  "Products", "Offers", "Carts", "Solver, middle shop (s)", "Solver, slowest shop (s)", "UNKNOWN",
  "Brute force, middle shop (s)",
];

/** Compares the two methods in the table by products, using only the measured medians. */
function compareWithBruteForce(rows: string[][]): string {
  const measured = rows.filter((row) => row[6] !== "not run");
  const names = (selected: string[][]): string => selected.map((row) => row[0]).join(", ");
  const solverFaster = measured.filter((row) => Number(row[3]) < Number(row[6]));
  const others = measured.filter((row) => !solverFaster.includes(row));
  return (
    `In the table by products, brute force was as fast as the solver or faster for shops with ` +
    `${names(others) || "no"} products. The solver was faster for ${names(solverFaster) || "none"}.`
  );
}

const report = `# Evaluation

This file is written by \`npm run evaluation\`. Every number in it was measured by that script
in a single run.

- Date: ${new Date().toLocaleDateString("en-CA")}
- Computer: ${cpus()[0]!.model}, ${cpus().length} cores, ${platform()} ${release()}
- Node.js ${process.version}, Z3 through the \`z3-solver\` npm package
- System load before the run: ${loadBefore.toFixed(1)} (other programs on the computer make the times longer)
- Each time, also for brute force, is the fastest of ${REPEATS} runs, or ${GROWTH_REPEATS} runs in the tables about growth. Other
  programs can only make a run slower, so the fastest one is disturbed the least.
- Time limit for each program: ${TIME_LIMIT.timeoutMilliseconds / 1000} seconds

## Correct results

**We wrote these ${programs.total} programs ourselves to look like realistic shops. They were not collected
from real shops.** The labels come from the brute-force checker, which does not use the
solver or the IR. ${programs.safe} programs are labelled SAFE and ${programs.total - programs.safe} UNSAFE.

A result counts as correct only if the verdict, the lowest profit and the number of units in
the cart all match the brute-force checker.

**Correct: ${programs.correct} of ${programs.total}.** Half of the programs are solved within ${inMilliseconds(median(programs.fastest))} ms, and the slowest
one takes ${inMilliseconds(Math.max(...programs.fastest))} ms. The times cover both solver questions.

${table(
  ["Program", "Products", "Offers", "Label", "Verifier", "Lowest profit (rupees)", "Correct", "Fastest (ms)", "Median (ms)"],
  programs.rows,
)}

## Growth with the number of products

Every shop here has 5 offers and at most 5 units of each product. Each row covers
${VARIANTS.length} shops with different prices. The shops come from \`evaluation/growth.ts\`.

${table(growthHeader, byProducts)}

## Growth with the number of offers

Every shop here has 3 products and at most 5 units of each.

${table(growthHeader, byOffers)}

## Reading these numbers

- ${compareWithBruteForce(byProducts)}
- The number of carts is multiplied by 6 for every extra product. Brute force has to visit
  all of them, and is run here only up to ${MAX_BRUTE_FORCE_CARTS.toLocaleString("en-US")} carts.
- Solving time depends on the prices and offers and not only on the size, so a larger shop
  is sometimes faster than a smaller one.
- These programs are small and written by us. The times say little about shops with
  hundreds of products.
`;
writeFileSync(here("../docs/evaluation.md"), report);
console.log("\nWrote docs/evaluation.md");
process.exit(0);
