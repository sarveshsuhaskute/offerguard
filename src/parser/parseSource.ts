// Runs phases 1 and 2 together: source text in, AST and all mistakes out.
import { sortDiagnostics, type Diagnostic } from "../diagnostics.ts";
import { lex } from "../lexer/lexer.ts";
import type { Token } from "../lexer/tokens.ts";
import type { Program } from "./ast.ts";
import { parse } from "./parser.ts";

export interface SourceResult {
  tokens: Token[];
  program: Program;
  /** Mistakes from the lexer and the parser, in source order. */
  diagnostics: Diagnostic[];
}

export function parseSource(source: string): SourceResult {
  const { tokens, diagnostics: lexerDiagnostics } = lex(source);
  const { program, diagnostics: parserDiagnostics } = parse(tokens);
  return {
    tokens,
    program,
    diagnostics: sortDiagnostics([...lexerDiagnostics, ...parserDiagnostics]),
  };
}
