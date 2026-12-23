// Describes the output of every compiler phase as text.
// `offerguard explain` and the second tab of the web page both use this.
import { generateCheckout } from "./codegen/checkout.ts";
import type { Compilation } from "./compile.ts";
import { printIr } from "./ir/print.ts";
import { printAst } from "./parser/print.ts";

export interface PhaseOutput {
  title: string;
  /** One sentence about what the phase does. */
  summary: string;
  text: string;
}

/** Phases that did not run, because an earlier one found mistakes, are left out. */
export function explainPhases(compilation: Compilation): PhaseOutput[] {
  const { tokens, program, symbols, ir, optimized } = compilation;
  const phases: PhaseOutput[] = [
    {
      title: "Tokens",
      summary: "The lexer splits the source text into tokens with a line and column.",
      text: tokens
        .map(({ kind, text, span }) => {
          const place = `${span.start.line}:${span.start.column}`;
          return `${place.padEnd(7)} ${kind.padEnd(10)} ${text}`.trimEnd();
        })
        .join("\n"),
    },
    {
      title: "AST",
      summary: "The parser builds a tree of blocks and clauses.",
      text: printAst(program),
    },
  ];

  if (symbols !== null) {
    phases.push({
      title: "Symbol table",
      summary: "Semantic analysis records every name, then checks names, values and dates.",
      text: [...symbols.values()]
        .map(({ name, kind, span }) => `${name.padEnd(16)} ${kind.padEnd(8)} line ${span.start.line}`)
        .join("\n"),
    });
  }
  if (ir !== null) {
    phases.push({
      title: "IR",
      summary: "Lowering turns the program into typed pricing steps.",
      text: printIr(ir),
    });
  }
  if (optimized !== null) {
    const changes = optimized.changes.map((change) => `  ${change}`);
    phases.push(
      {
        title: "Optimized IR",
        summary: "The optimizer shortens the IR without changing any price.",
        text: [
          "changes, besides constant folding:",
          ...(changes.length > 0 ? changes : ["  (none)"]),
          "",
          printIr(optimized.ir),
        ].join("\n"),
      },
      {
        title: "Generated code",
        summary: "The code generator writes the checkout in TypeScript.",
        text: generateCheckout(optimized.ir),
      },
    );
  }
  return phases;
}
