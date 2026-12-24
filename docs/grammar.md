# OfferLang grammar

Source files use the extension `.offer`. The grammar is written for a hand-written
recursive-descent parser: each rule below becomes one function.

## Tokens

| Token    | Shape                                   | Examples             |
| -------- | --------------------------------------- | -------------------- |
| `NAME`   | letter or `_`, then letters, digits, `_`| `shirt`, `SALE20`    |
| `NUMBER` | digits, optionally `.` and more digits  | `5`, `1000`, `99.50` |
| `DATE`   | 4 digits `-` 2 digits `-` 2 digits      | `2027-01-31`         |
| `STRING` | text in double quotes, on one line      | `"Campus Tees"`      |
| symbols  | `{` `}` `(` `)` `,` `%` `+` `>=` `<=` `>` `<` `=` |            |
| keywords | listed below                            |                      |

- Spaces, tabs and line breaks only separate tokens.
- A comment starts with `//` and runs to the end of the line.
- The lexer always takes the longest token that fits, so `2027-01-31` is one `DATE` and
  `>=` is one symbol.
- Names and keywords are case-sensitive. Keywords are lower case and cannot be names.
- The language has no minus sign, so `-` appears only inside a `DATE`.
- The lexer checks only the shape of a date. Semantic analysis rejects `2027-02-30`.

Keywords:

```text
shop product offer
limit quantity coupons per order require profit
price cost
type automatic coupon cashback
give off cart buy get free on
funded by partner min cap starts ends not with
when and or
```

## Grammar rules

`{ x }` means zero or more, `[ x ]` means optional, and `|` separates choices. Text in
double quotes is a literal token.

```ebnf
program       = { shopBlock | productBlock | offerBlock } EOF ;

shopBlock     = "shop" STRING "{" { shopClause } "}" ;
shopClause    = limitClause | requireClause ;
limitClause   = "limit" ( "quantity" NUMBER "per" "product"
                        | "coupons"  NUMBER "per" "order" ) ;
requireClause = "require" "profit" ">=" NUMBER ;

productBlock  = "product" NAME "{" { productClause } "}" ;
productClause = "price" NUMBER
              | "cost" NUMBER ;

offerBlock    = "offer" NAME "{" { offerClause } "}" ;
offerClause   = typeClause | giveClause | buyClause | fundedClause | minClause
              | capClause | startsClause | endsClause | notWithClause
              | whenClause ;
typeClause    = "type" ( "automatic" | "coupon" | "cashback" ) ;
giveClause    = "give" NUMBER [ "%" ] [ "off" ( "cart" | nameList ) ] ;
buyClause     = "buy" NUMBER "get" NUMBER "free" "on" nameList ;
fundedClause  = "funded" "by" ( "shop" | "partner" ) ;
minClause     = "min" "cart" NUMBER ;
capClause     = "cap" NUMBER ;
startsClause  = "starts" DATE ;
endsClause    = "ends" DATE ;
notWithClause = "not" "with" nameList ;

nameList      = NAME { "," NAME } ;

whenClause    = "when" expression ;
expression    = conjunction { "or" conjunction } ;
conjunction   = negation { "and" negation } ;
negation      = "not" negation | comparison ;
comparison    = sum [ ( ">=" | "<=" | ">" | "<" | "=" ) sum ] ;
sum           = operand { "+" operand } ;
operand       = NUMBER | "cart" | "quantity" NAME | "(" expression ")" ;
```

## Nested conditions

The rules from `expression` to `operand` form a ladder, with one step for each level of
precedence. Operators lower on the ladder hold tighter and end up deeper in the tree:

| Level      | Operators                     | Groups                                 |
| ---------- | ----------------------------- | -------------------------------------- |
| loosest    | `or`                          | from the left                          |
|            | `and`                         | from the left                          |
|            | `not`                         | before its operand                     |
|            | `>=` `<=` `>` `<` `=`         | cannot be chained                      |
| tightest   | `+`                           | from the left                          |

`when (cart >= 2500 and quantity shirt >= 2) or quantity mug >= 3` gives this tree:

```text
or
  and
    >=
      cart
      2500
    >=
      quantity shirt
      2
  >=
    quantity mug
    3
```

Brackets are not in the tree. They have already decided its shape.

**Why this needs a real parser.** `operand` contains `"(" expression ")"`, so the rules are
recursive, and brackets can be nested to any depth. Matching them needs a memory that can
grow. A regular expression or a finite automaton has no such memory, so OfferLang is not a
regular language. In a recursive-descent parser, the call stack is that memory: every open
bracket is one unfinished call of `parseExpression`.

The parser refuses conditions with more than 500 operands, brackets and `not` operators, so
that a strange program cannot overflow the call stack.

## Why one token of lookahead is enough

The grammar is LL(1): the parser never has to guess and go back.

- Every block and every clause starts with a different keyword, so the next token
  decides which function to call.
- After `limit`, the next token is `quantity` or `coupons`.
- After the number in `give`, a `%` means a percentage and anything else means money.
  Then `off` means a target follows.
- After `off`, the next token is the keyword `cart` or a `NAME`. `cart` is reserved,
  so no product can have that name.
- A `nameList` continues only if the next token is a comma. A clause never starts with
  a comma.
- Inside a condition, `not`, `(`, a number, `cart` and `quantity` each start a different
  rule. After a complete condition, `not` can only start a `not with` clause, because the
  operator `not` never comes after its operand.
- There is no left recursion, so no function calls itself without first reading a
  token. A left-recursive rule such as `expression = expression "or" conjunction` would
  call itself forever. We use a loop instead, and build the tree from the left.

## Mistakes in the source

One run reports as many separate mistakes as it can. Semantic analysis runs only when the
lexer and parser found none.

**In the lexer.** The lexer reports a mistake and still produces a token when it can guess
what was meant, so that the parser does not report the same mistake again.

| Source            | Reported as                          | Token produced     |
| ----------------- | ------------------------------------ | ------------------ |
| `1,000`           | numbers are written without commas   | `NUMBER` 1000      |
| `31-1-2027`       | this is not a date                   | `DATE`             |
| `"Campus Tees {`  | this text has no closing quote       | `STRING`, then `{` |
| other characters  | unexpected character                 | none               |

**In the parser.** The parser uses panic-mode recovery:

1. When a clause is wrong, the parser reports it and gives up on that clause.
2. It skips tokens until the next clause keyword of the same kind of block, a `}`, the
   start of a new block, or the end of the file. It carries on from there.
3. It reports at most one mistake at any token, because a second one there would only be
   a consequence of the first.

`shop` and `product` also appear inside clauses, in `funded by shop` and `per product`.
While skipping, the parser therefore treats them as the start of a block only if a title or
name follows. Looking at a second token is needed only to recover from mistakes. It is never
needed to parse a correct program. In the same way, `not` counts as the start of a clause
only if `with` follows, because otherwise it belongs to a condition.

## What the grammar does not check

The parser accepts these, and semantic analysis reports them. This keeps
the grammar small and gives clearer messages than "unexpected token".

- No `shop` block, more than one `shop` block, or no products
- A clause that is missing or repeated, such as a product with no `cost`
- `50.5` used as a quantity or percentage, or money with three decimal places
- A percentage that is not from 1 to 100
- Clauses that do not fit together, such as `cap` on a flat discount, or cashback with
  `off cart`
- Conditions with wrong types, such as `cart >= quantity shirt` or `cart and 5`
- Unknown or duplicate names, impossible dates, and `ends` before `starts`
- An offer that is `not with` itself
