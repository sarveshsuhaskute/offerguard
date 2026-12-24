// Assembles native code for many programs into one small executable, and runs it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { IrProgram } from "../../src/ir/ir.ts";
import { RESULTS } from "../../src/native/lower.ts";
import { generateNative } from "../../src/native/native.ts";

/** Native code is written for Apple computers with an ARM processor, and needs clang. */
export const canRunNative = ((): boolean => {
  if (process.platform !== "darwin" || process.arch !== "arm64") return false;
  try {
    execFileSync("clang", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

export type NativeCall =
  | { kind: "eligible"; program: number; quantities: bigint[]; day: bigint }
  | { kind: "price"; program: number; quantities: bigint[]; used: bigint };

/** Returns the results of each call: one number for "eligible" and seven for "price". */
export function runNative(
  programs: IrProgram[],
  calls: NativeCall[],
  registers: readonly string[],
): bigint[][] {
  const folder = mkdtempSync(join(tmpdir(), "offerguard-native-"));
  try {
    const parts = programs.map((ir, i) => generateNative(ir, { prefix: `p${i}`, registers }).assembly);
    writeFileSync(join(folder, "all.s"), parts.join("\n"));
    writeFileSync(join(folder, "main.c"), driver(programs.length));
    execFileSync("clang", ["-O1", "all.s", "main.c", "-o", "run"], { cwd: folder });

    const input = calls.map((call) => {
      const isPrice = call.kind === "price";
      const second = isPrice ? call.used : call.day;
      return [isPrice ? 1 : 0, call.program, second, call.quantities.length, ...call.quantities].join(" ");
    });
    const output = execFileSync(join(folder, "run"), {
      input: `${input.join("\n")}\n`,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    });
    return output.trimEnd().split("\n").map((line) => line.split(" ").map(BigInt));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Reads one call from each line of the input and prints its results on one line. */
function driver(count: number): string {
  const all = (write: (i: number) => string): string =>
    Array.from({ length: count }, (_, i) => write(i)).join("\n");
  return `#include <stdint.h>
#include <stdio.h>
${all((i) => `int64_t p${i}_eligible(const int64_t *, int64_t);
void p${i}_price(const int64_t *, int64_t, int64_t *);`)}
int64_t (*eligible[])(const int64_t *, int64_t) = {${all((i) => `p${i}_eligible,`)}};
void (*price[])(const int64_t *, int64_t, int64_t *) = {${all((i) => `p${i}_price,`)}};

int main(void) {
  long long isPrice, program, second, count, value;
  while (scanf("%lld %lld %lld %lld", &isPrice, &program, &second, &count) == 4) {
    int64_t quantities[64], results[${RESULTS.length}];
    for (int i = 0; i < count; i++) {
      scanf("%lld", &value);
      quantities[i] = value;
    }
    if (!isPrice) {
      printf("%lld\\n", (long long)eligible[program](quantities, second));
      continue;
    }
    price[program](quantities, second, results);
    for (int i = 0; i < ${RESULTS.length}; i++) {
      printf(i == ${RESULTS.length - 1} ? "%lld\\n" : "%lld ", (long long)results[i]);
    }
  }
  return 0;
}
`;
}
