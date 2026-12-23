// Writes generated/<name>/ again for every example. Run it after changing the generator.
// Unsafe examples are included, because tests run their code too.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { generateCheckout } from "../src/codegen/checkout.ts";
import { generateTests } from "../src/codegen/tests.ts";
import { compile } from "../src/compile.ts";

for (const file of readdirSync("examples")) {
  if (!file.endsWith(".offer") || file.startsWith("bad-")) continue;
  const { checked, optimized } = compile(readFileSync(`examples/${file}`, "utf8"));
  const folder = `generated/${file.replace(".offer", "")}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/checkout.ts`, generateCheckout(optimized!.ir));
  writeFileSync(`${folder}/checkout.test.ts`, generateTests(checked!));
}
