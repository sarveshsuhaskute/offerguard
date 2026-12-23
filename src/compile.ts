// Runs the phases in order: lexer, parser, semantic analysis, IR, optimizer.
// If a phase reports mistakes, the later phases do not run and their results are null.
import type { Diagnostic } from "./diagnostics.ts";
import type { IrProgram } from "./ir/ir.ts";
import { lower } from "./ir/lower.ts";
import type { Token } from "./lexer/tokens.ts";
import type { Program } from "./parser/ast.ts";
import { optimize, type Optimization } from "./optimizer/optimize.ts";
import { parseSource } from "./parser/parseSource.ts";
import { analyze } from "./semantics/analyze.ts";
import type { CheckedProgram, SymbolTable } from "./semantics/checked.ts";

export interface Compilation {
  tokens: Token[];
  program: Program;
  symbols: SymbolTable | null;
  checked: CheckedProgram | null;
  /** The IR as it was before optimizing. */
  ir: IrProgram | null;
  /** The optimized IR, which the verifier and the code generator use. */
  optimized: Optimization | null;
  diagnostics: Diagnostic[];
}

export function compile(source: string): Compilation {
  const { tokens, program, diagnostics } = parseSource(source);
  if (diagnostics.length > 0) {
    return {
      tokens, program, symbols: null, checked: null, ir: null, optimized: null, diagnostics,
    };
  }
  const { symbols, checked, diagnostics: semanticDiagnostics } = analyze(program);
  const ir = checked === null ? null : lower(checked);
  const optimized = ir === null ? null : optimize(ir);
  return { tokens, program, symbols, checked, ir, optimized, diagnostics: semanticDiagnostics };
}
