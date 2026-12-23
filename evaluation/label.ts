// Labels every evaluation program with the brute-force checker and writes labels.json.
// The verifier is not used here, so the labels are an independent answer.
// Usage: npm run evaluation:label
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { bruteForce } from "../src/bruteforce/bruteforce.ts";
import { compile } from "../src/compile.ts";
import { formatMoney, money } from "../src/semantics/values.ts";

export interface Label {
  verdict: "SAFE" | "UNSAFE";
  /** In rupees. */
  lowestProfit: string;
  units: number;
  ordersChecked: number;
}

const folder = new URL("programs/", import.meta.url);
const labels: Record<string, Label> = {};

for (const file of readdirSync(folder).sort()) {
  const { checked, diagnostics } = compile(readFileSync(new URL(file, folder), "utf8"));
  if (checked === null) throw new Error(`${file}: ${diagnostics[0]?.message}`);
  const { verdict, worst, ordersChecked } = bruteForce(checked);
  const units = [...worst.cart.values()].reduce((total, count) => total + Number(count), 0);
  labels[file.replace(".offer", "")] = {
    verdict,
    lowestProfit: formatMoney(money(worst.profit)),
    units,
    ordersChecked,
  };
  console.log(`${file.padEnd(24)} ${verdict.padEnd(7)} ${formatMoney(money(worst.profit)).padStart(10)}  ${worst.offers.join(" + ")}`);
}

writeFileSync(new URL("labels.json", import.meta.url), `${JSON.stringify(labels, null, 2)}\n`);
const count = (verdict: string): number =>
  Object.values(labels).filter((label) => label.verdict === verdict).length;
console.log(`${count("SAFE")} SAFE, ${count("UNSAFE")} UNSAFE`);
