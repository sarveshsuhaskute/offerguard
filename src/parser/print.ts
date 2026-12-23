// Prints the AST as an indented tree, for `offerguard explain` and the web page.
import type { OfferClause, Program, ProductClause, ShopClause } from "./ast.ts";

type Clause = ShopClause | ProductClause | OfferClause;

export function printAst(program: Program): string {
  const block = (heading: string, clauses: Clause[]): string[] => [
    `  ${heading}`,
    ...clauses.map((clause) => `    ${printClause(clause)}`),
  ];
  return [
    "program",
    ...program.shops.flatMap(({ title, clauses }) => block(`shop "${title}"`, clauses)),
    ...program.products.flatMap(({ name, clauses }) => block(`product ${name.text}`, clauses)),
    ...program.offers.flatMap(({ name, clauses }) => block(`offer ${name.text}`, clauses)),
  ].join("\n");
}

/** The kind of the clause and its fields, for example: give value=20 unit=percent target=cart */
function printClause(clause: Clause): string {
  const fields = Object.entries(clause)
    .filter(([key]) => key !== "kind" && key !== "span")
    .map(([key, value]) => `${key}=${printValue(value)}`);
  return [clause.kind, ...fields].join(" ");
}

function printValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(printValue).join(", ")}]`;
  if (typeof value !== "object" || value === null) return String(value);
  if ("text" in value) return String(value.text); // a name, number or date
  if ("names" in value) return printValue(value.names); // products as a target
  return "cart";
}
