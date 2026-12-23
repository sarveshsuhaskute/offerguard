// Source positions and error messages, shared by every phase of the compiler.

/** A place in the source. Lines and columns both start at 1. */
export interface Position {
  line: number;
  column: number;
}

/** A piece of source text. `end` is the position just after the last character. */
export interface Span {
  start: Position;
  end: Position;
}

export interface Diagnostic {
  message: string;
  span: Span;
  /** Optional advice on how to fix the problem. */
  hint?: string;
}

/** Puts diagnostics in source order. */
export function sortDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort(
    (a, b) =>
      a.span.start.line - b.span.start.line || a.span.start.column - b.span.start.column,
  );
}

/** Formats one diagnostic with the source line and a marker under the problem. */
export function formatDiagnostic(
  diagnostic: Diagnostic,
  source: string,
  fileName: string,
): string {
  const { start, end } = diagnostic.span;
  const sourceLine = (source.split("\n")[start.line - 1] ?? "").replace("\r", "");
  const lineNumber = String(start.line);
  const margin = " ".repeat(lineNumber.length);

  // Tabs are kept in the indentation so that the marker lines up with the text above it.
  const indentation = sourceLine.slice(0, start.column - 1).replace(/[^\t]/g, " ");
  const markerLength = end.line === start.line ? Math.max(1, end.column - start.column) : 1;

  const lines = [
    `${fileName}:${start.line}:${start.column}: error: ${diagnostic.message}`,
    `  ${lineNumber} | ${sourceLine}`,
    `  ${margin} | ${indentation}${"^".repeat(markerLength)}`,
  ];
  if (diagnostic.hint !== undefined) {
    lines.push(`  ${margin} = hint: ${diagnostic.hint}`);
  }
  return lines.join("\n");
}
