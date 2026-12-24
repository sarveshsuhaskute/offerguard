// Phase 1: the lexer. It turns source text into a list of tokens.
//
// The lexer reads one character at a time and always takes the longest token that fits.
// When it finds a mistake it reports it and still produces a sensible token if it can,
// so that the parser can carry on and find other mistakes.
import type { Diagnostic, Position, Span } from "../diagnostics.ts";
import { isKeyword, type Token, type TokenKind } from "./tokens.ts";

export interface LexResult {
  /** Always ends with an EOF token. */
  tokens: Token[];
  diagnostics: Diagnostic[];
}

export function lex(source: string): LexResult {
  return new Lexer(source).run();
}

class Lexer {
  private readonly source: string;
  private readonly tokens: Token[] = [];
  private readonly diagnostics: Diagnostic[] = [];
  private offset = 0;
  private line = 1;
  private column = 1;

  constructor(source: string) {
    this.source = source;
  }

  run(): LexResult {
    while (!this.atEnd()) {
      this.readToken();
    }
    this.addToken("EOF", "", this.position());
    return { tokens: this.tokens, diagnostics: this.diagnostics };
  }

  /** The first character decides what kind of token follows. */
  private readToken(): void {
    const char = this.peek();
    if (isSpace(char)) {
      this.advance();
    } else if (char === "/" && this.peek(1) === "/") {
      this.skipComment();
    } else if (isLetter(char)) {
      this.readWord();
    } else if (isDigit(char)) {
      this.readNumberOrDate();
    } else if (char === '"') {
      this.readString();
    } else {
      this.readSymbol();
    }
  }

  private skipComment(): void {
    while (!this.atEnd() && this.peek() !== "\n") {
      this.advance();
    }
  }

  /** A word is a keyword if it is in the keyword list, otherwise a name. */
  private readWord(): void {
    const start = this.position();
    let text = "";
    while (isLetter(this.peek()) || isDigit(this.peek())) {
      text += this.advance();
    }
    this.addToken(isKeyword(text) ? text : "NAME", text, start);
  }

  private readNumberOrDate(): void {
    const start = this.position();
    let text = this.readDigits();

    // The language has no minus sign, so digits followed by "-" can only be a date.
    if (this.peek() === "-" && isDigit(this.peek(1))) {
      this.readRestOfDate(text, start);
      return;
    }

    // A number is never followed directly by a comma, so "1,000" is a grouped number.
    let hasCommas = false;
    while (this.peek() === "," && isDigit(this.peek(1))) {
      hasCommas = true;
      this.advance();
      text += this.readDigits();
    }
    if (this.peek() === "." && isDigit(this.peek(1))) {
      text += this.advance() + this.readDigits();
    }
    if (hasCommas) {
      this.report("numbers are written without commas", start, `write ${text}`);
    }
    this.addToken("NUMBER", text, start);
  }

  private readRestOfDate(year: string, start: Position): void {
    const parts = [year];
    while (this.peek() === "-" && isDigit(this.peek(1))) {
      this.advance();
      parts.push(this.readDigits());
    }
    const lengths = parts.map((part) => part.length).join("-");
    if (lengths !== "4-2-2") {
      this.report("this is not a date", start, "dates are written YYYY-MM-DD, like 2027-01-31");
    }
    this.addToken("DATE", parts.join("-"), start);
  }

  private readDigits(): string {
    let digits = "";
    while (isDigit(this.peek())) {
      digits += this.advance();
    }
    return digits;
  }

  /** The text of a STRING token does not include the quotes. */
  private readString(): void {
    const start = this.position();
    const restOfLine = this.source.slice(this.offset + 1).split(/\r?\n/, 1)[0] ?? "";
    const isClosed = restOfLine.includes('"');

    // If the closing quote is missing, stop before "{" so that the block can still be read.
    const endCharacter = isClosed ? '"' : "{";
    this.advance();
    let text = "";
    while (!this.atEnd() && !"\r\n".includes(this.peek()) && this.peek() !== endCharacter) {
      text += this.advance();
    }
    if (isClosed) {
      this.advance();
    } else {
      this.report("this text has no closing quote", start, 'add " at the end of the text');
    }
    this.addToken("STRING", text.trim(), start);
  }

  private readSymbol(): void {
    const start = this.position();
    const char = this.advance();
    switch (char) {
      case "{":
      case "}":
      case "(":
      case ")":
      case ",":
      case "%":
      case "+":
      case "=":
        this.addToken(char, char, start);
        return;
      case ">":
      case "<":
        // The longest token wins, so ">=" is one token and not ">" followed by "=".
        if (this.peek() === "=") {
          this.advance();
          this.addToken(`${char}=`, `${char}=`, start);
        } else {
          this.addToken(char, char, start);
        }
        return;
      case "-":
        this.report('unexpected "-"', start, "OfferLang has no negative numbers");
        return;
      default:
        this.report(`unexpected character "${char}"`, start);
    }
  }

  // Helpers

  private atEnd(): boolean {
    return this.offset >= this.source.length;
  }

  /** The character `distance` places ahead, or "" past the end of the source. */
  private peek(distance = 0): string {
    return this.source.charAt(this.offset + distance);
  }

  /** Moves past one character and returns it. */
  private advance(): string {
    // A code point can take two places in a JavaScript string, for example an emoji.
    const char = String.fromCodePoint(this.source.codePointAt(this.offset) ?? 0);
    this.offset += char.length;
    if (char === "\n") {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += char.length;
    }
    return char;
  }

  private position(): Position {
    return { line: this.line, column: this.column };
  }

  private spanFrom(start: Position): Span {
    return { start, end: this.position() };
  }

  private addToken(kind: TokenKind, text: string, start: Position): void {
    this.tokens.push({ kind, text, span: this.spanFrom(start) });
  }

  private report(message: string, start: Position, hint?: string): void {
    const diagnostic: Diagnostic = { message, span: this.spanFrom(start) };
    if (hint !== undefined) {
      diagnostic.hint = hint;
    }
    this.diagnostics.push(diagnostic);
  }
}

function isSpace(char: string): boolean {
  return char === " " || char === "\t" || char === "\r" || char === "\n";
}

function isDigit(char: string): boolean {
  return char >= "0" && char <= "9";
}

function isLetter(char: string): boolean {
  return (char >= "a" && char <= "z") || (char >= "A" && char <= "Z") || char === "_";
}
