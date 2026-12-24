import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import { canRunNative } from "./support/nativeRunner.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const folder = mkdtempSync(join(tmpdir(), "offerguard-"));
afterAll(() => rmSync(folder, { recursive: true }));

/** Runs the real command in its own process. */
function offerguard(...args: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    execFile(join(root, "bin/offerguard.js"), args, { cwd: root }, (error, stdout, stderr) => {
      resolve({ code: Number(error?.code ?? 0), output: stdout + stderr });
    });
  });
}

const UNSAFE_FILE = "examples/01-campus-tees.offer";
const SAFE_FILE = "examples/02-campus-tees-fixed.offer";

describe.concurrent("offerguard", () => {
  test("check: UNSAFE prints the bill and fixes, and exits with 1", async () => {
    const { code, output } = await offerguard("check", UNSAFE_FILE);
    expect(code).toBe(1);
    expect(output).toMatch(/^UNSAFE\nThe shop loses 115\.00 rupees/);
    expect(output).toContain('1. add "not with SALE20" to WELCOME');
    expect(output).not.toContain("Warning");
  });

  test("check: SAFE exits with 0", async () => {
    const { code, output } = await offerguard("check", SAFE_FILE);
    expect(code).toBe(0);
    expect(output).toMatch(/^SAFE\n/);
    expect(output).toContain("at most 5 of each product");
    expect(output).toContain("Lowest possible profit: 20.00 rupees");
  });

  test("check: UNKNOWN exits with 3", async () => {
    const { code, output } = await offerguard(
      "check", "examples/large/large-shop.offer", "--time-limit", "0.001",
    );
    expect(code).toBe(3);
    expect(output).toMatch(/^UNKNOWN\n/);
  });

  test("check: mistakes in the program exit with 2", async () => {
    const { code, output } = await offerguard("check", "examples/bad-syntax.offer");
    expect(code).toBe(2);
    expect(output).toContain("3 mistakes");
  });

  test("build: writes both files for a SAFE program", async () => {
    const out = join(folder, "safe");
    const { code } = await offerguard("build", SAFE_FILE, "--out", out);
    expect(code).toBe(0);
    for (const file of ["checkout.ts", "checkout.test.ts"]) {
      const expected = readFileSync(join(root, "generated/02-campus-tees-fixed", file), "utf8");
      expect(readFileSync(join(out, file), "utf8")).toBe(expected);
    }
  });

  test("build: writes nothing for an UNSAFE program, except with --force", async () => {
    const out = join(folder, "unsafe");
    const refused = await offerguard("build", UNSAFE_FILE, "--out", out);
    expect(refused.code).toBe(1);
    expect(refused.output).toContain("Nothing was written");
    expect(existsSync(out)).toBe(false);

    const forced = await offerguard("build", UNSAFE_FILE, "--out", out, "--force");
    expect(forced.code).toBe(1);
    expect(existsSync(join(out, "checkout.ts"))).toBe(true);
  });

  test("build --native: the C demo runs on this computer", { skip: !canRunNative }, async () => {
    const out = join(folder, "native");
    const { code } = await offerguard("build", SAFE_FILE, "--native", "--out", out);
    expect(code).toBe(0);
    execFileSync("clang", ["-Wall", "-Werror", "checkout.s", "demo.c", "-o", "demo"], { cwd: out });
    const result = execFileSync(join(out, "demo"), ["2"], { encoding: "utf8" });
    // The demo uses all three eligible offers: 2000 - 400 - 150 = 1450.
    expect(result).toMatch(/paid +145000\n/);
  });

  test("explain: shows the output of every phase", async () => {
    const { output } = await offerguard("explain", SAFE_FILE);
    const headings = ["TOKENS", "AST", "SYMBOL TABLE", "IR", "OPTIMIZED IR", "GENERATED CODE",
      "THREE-ADDRESS CODE", "ARM64 ASSEMBLY", "VERIFIER"];
    const positions = headings.map((heading) => output.indexOf(`\n${heading}\n`));
    expect(positions).toEqual(positions.toSorted((a, b) => a - b));
    expect(positions).not.toContain(-1);
  });

  test("wrong commands show the usage and exit with 2", async () => {
    const commands = [
      [], ["fly", UNSAFE_FILE], ["check"], ["check", "missing.offer"], ["check", "--wrong"],
      ["check", UNSAFE_FILE, "--time-limit", "soon"],
    ];
    for (const args of commands) {
      const { code, output } = await offerguard(...args);
      expect([code, output.includes("Usage:")], args.join(" ")).toEqual([2, true]);
    }
  });
});
