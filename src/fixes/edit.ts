// Small changes to the program text. Fixes are shown to the shop owner as changed source
// lines, so we edit the text itself and keep the owner's layout and comments.
import type { Position, Span } from "../diagnostics.ts";

/** Replaces the text in `span` with `text`. */
export interface Edit {
  span: Span;
  text: string;
}

export function replaceText(span: Span, text: string): Edit {
  return { span, text };
}

export function insertAfter(span: Span, text: string): Edit {
  return { span: { start: span.end, end: span.end }, text };
}

export function applyEdit(source: string, { span, text }: Edit): string {
  const start = offsetOf(source, span.start);
  const end = offsetOf(source, span.end);
  return source.slice(0, start) + text + source.slice(end);
}

/** Turns a line and column, which start at 1, into a position in the text. */
function offsetOf(source: string, { line, column }: Position): number {
  const linesBefore = source.split("\n").slice(0, line - 1);
  return linesBefore.reduce((offset, text) => offset + text.length + 1, 0) + column - 1;
}
