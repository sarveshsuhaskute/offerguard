// Prints the AST as an indented tree, for `offerguard explain` and the web page.
import type { ExpressionNode, OfferClause, Program, ProductClause, ShopClause } from "./ast.ts";

type Clause = ShopClause | ProductClause | OfferClause;

export function printAst(program: Program): string {
  const block = (heading: string, clauses: Clause[]): string[] => [
    `  ${heading}`,
    ...clauses.flatMap((clause) =>
      clause.kind === "when"
        ? ["    when", ...printExpression(clause.condition, 6)]
        : [`    ${printClause(clause)}`],
    ),
  ];
  return [
    "program",
    ...program.shops.flatMap(({ title, clauses }) => block(`shop "${title}"`, clauses)),
    ...program.products.flatMap(({ name, clauses }) => block(`product ${name.text}`, clauses)),
    ...program.offers.flatMap(({ name, clauses }) => block(`offer ${name.text}`, clauses)),
  ].join("\n");
}

/** One line for each node, with its operands below it and further to the right. */
function printExpression(node: ExpressionNode, indentation: number): string[] {
  const line = (text: string): string => " ".repeat(indentation) + text;
  const inner = (child: ExpressionNode): string[] => printExpression(child, indentation + 2);
  switch (node.kind) {
    case "or":
    case "and":
      return [line(node.kind), ...inner(node.left), ...inner(node.right)];
    case "not":
      return [line("not"), ...inner(node.operand)];
    case "comparison":
      return [line(node.operator), ...inner(node.left), ...inner(node.right)];
    case "sum":
      return [line("+"), ...inner(node.left), ...inner(node.right)];
    case "number":
      return [line(node.text)];
    case "cart":
      return [line("cart")];
    case "quantity":
      return [line(`quantity ${node.product.text}`)];
  }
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
