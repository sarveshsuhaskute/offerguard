// The command line tool: offerguard check, build and explain.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { generateCheckout } from "../codegen/checkout.ts";
import { generateTests } from "../codegen/tests.ts";
import { compile, type Compilation } from "../compile.ts";
import { formatDiagnostic } from "../diagnostics.ts";
import { explainPhases } from "../explain.ts";
import { suggestFixes } from "../fixes/suggest.ts";
import { DEMO_PROGRAM, generateHeader, generateNative } from "../native/native.ts";
import { NativeLimitError } from "../native/sizes.ts";
import { formatSuggestions, formatVerification } from "../verifier/report.ts";
import { verify, type Verification } from "../verifier/verify.ts";

/** Scripts can use the exit code to see the result. */
export const EXIT_CODES = { SAFE: 0, UNSAFE: 1, mistake: 2, UNKNOWN: 3 } as const;

const USAGE = `Usage:
  offerguard check <file.offer>     find the order that loses the most, or prove there is none
  offerguard build <file.offer>     check, then write checkout.ts and checkout.test.ts
  offerguard explain <file.offer>   show the output of every compiler phase

Options:
  --time-limit <seconds>   time limit for the solver (default 60)
  --out <folder>           build: where to write the files (default out/<name>)
  --native                 build: also write ARM64 assembly for macOS, with a C demo
  --force                  build: write the files even if the result is not SAFE

Exit codes: 0 SAFE, 1 UNSAFE, 2 mistake in the program or command, 3 UNKNOWN`;

/** Thrown for wrong commands. The message is shown to the user. */
class UsageError extends Error {}

interface Command {
  name: "check" | "build" | "explain";
  file: string;
  source: string;
  timeoutMilliseconds: number;
  outputFolder: string;
  native: boolean;
  force: boolean;
}

/** Runs one command and returns the exit code. */
export async function main(args: string[]): Promise<number> {
  if (args.length === 0 || args.includes("--help")) {
    console.log(USAGE);
    return args.length === 0 ? EXIT_CODES.mistake : 0;
  }
  let command: Command;
  try {
    command = readCommand(args);
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    return EXIT_CODES.mistake;
  }

  const compilation = compile(command.source);
  if (command.name === "explain") {
    for (const { title, summary, text } of explainPhases(compilation)) {
      printHeading(title);
      console.log(`${summary}\n\n${text}`);
    }
    printHeading("Verifier");
  }
  if (compilation.optimized === null) return reportMistakes(command, compilation);

  const result = await checkProgram(command, compilation.optimized.ir);
  if (command.name === "build") return build(command, compilation, result);
  return EXIT_CODES[result.verdict];
}

function readCommand(args: string[]): Command {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      "time-limit": { type: "string", default: "60" },
      out: { type: "string" },
      native: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
    },
  });
  const [name, file, ...extra] = positionals;
  if (name !== "check" && name !== "build" && name !== "explain") {
    throw new UsageError(`Unknown command: ${name ?? "(none)"}`);
  }
  if (file === undefined || extra.length > 0) {
    throw new UsageError(`"${name}" needs exactly one file`);
  }
  const seconds = Number(values["time-limit"]);
  if (!(seconds > 0 && seconds <= 86_400)) {
    throw new UsageError("The time limit must be a number of seconds above 0");
  }
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    throw new UsageError(`Cannot read ${file}`);
  }
  return {
    name,
    file,
    source,
    timeoutMilliseconds: Math.ceil(seconds * 1000),
    outputFolder: values.out ?? join("out", basename(file, ".offer")),
    native: values.native,
    force: values.force,
  };
}

function reportMistakes({ source, file }: Command, { diagnostics }: Compilation): number {
  for (const diagnostic of diagnostics) {
    console.error(`${formatDiagnostic(diagnostic, source, file)}\n`);
  }
  console.error(diagnostics.length === 1 ? "1 mistake" : `${diagnostics.length} mistakes`);
  return EXIT_CODES.mistake;
}

type Ir = Parameters<typeof verify>[0];

/** Verifies the program and prints the result, with fixes if it is UNSAFE. */
async function checkProgram(command: Command, ir: Ir): Promise<Verification> {
  const { source, timeoutMilliseconds } = command;
  const result = await verify(ir, { timeoutMilliseconds });
  console.log(formatVerification(ir, result, source));
  const timeLabel = result.verdict === "UNKNOWN" ? "Stopped after" : "Solved in";
  console.log(`\n${timeLabel} ${(result.milliseconds / 1000).toFixed(2)} seconds`);
  if (result.verdict === "UNSAFE") {
    const suggestions = await suggestFixes(source, result.order, timeoutMilliseconds);
    console.log(`\n${formatSuggestions(suggestions, result.order)}`);
  }
  return result;
}

/** Without --force, checkout code is written only for programs that are proved SAFE. */
function build(
  { outputFolder, native, force }: Command,
  { checked, optimized }: Compilation,
  { verdict }: Verification,
): number {
  if (verdict !== "SAFE" && !force) {
    console.log(`\nNothing was written, because the result is ${verdict}. Use --force to write anyway.`);
    return EXIT_CODES[verdict];
  }
  const { ir } = optimized!;
  const files = new Map([
    ["checkout.ts", generateCheckout(ir)],
    ["checkout.test.ts", generateTests(checked!)],
  ]);
  if (native) {
    try {
      files.set("checkout.s", generateNative(ir).assembly);
      files.set("checkout.h", generateHeader(ir));
      files.set("demo.c", DEMO_PROGRAM);
    } catch (error) {
      if (!(error instanceof NativeLimitError)) throw error;
      console.error(`\nNothing was written, because ${error.message}.`);
      return EXIT_CODES.mistake;
    }
  }
  mkdirSync(outputFolder, { recursive: true });
  for (const [name, text] of files) writeFileSync(join(outputFolder, name), text);
  console.log(`\nWrote ${[...files.keys()].join(", ")} to ${outputFolder}`);
  return EXIT_CODES[verdict];
}

function printHeading(title: string): void {
  console.log(`\n${"=".repeat(70)}\n${title.toUpperCase()}\n${"=".repeat(70)}`);
}
