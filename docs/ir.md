# The intermediate representation (IR)

The IR is a checked program written as a short list of typed pricing steps. The verifier
and the code generator both start from it, and neither of them looks at the AST. They
therefore cannot give a rule two different meanings. Both use the optimized IR, described
in `docs/optimizer.md`.

## Parts of an IR program

| Part         | Contents                                                           |
| ------------ | ------------------------------------------------------------------ |
| `limits`     | Quantity limit, coupon limit and required profit                   |
| `setup`      | Steps run once per cart. They set `subtotal` and `totalCost`       |
| `conditions` | Numbered tests on the cart and the date, such as `c1`              |
| `offers`     | Each offer, whether it is a coupon, and the conditions it needs    |
| `conflicts`  | Pairs of offers that cannot be used together                       |
| `steps`      | Pricing steps, run once for each combination of offers             |

A condition is a tree of `and`, `or` and `not` with `>=` comparisons at the ends. An offer
needs *all* of its conditions. The other comparisons are translated, because all values are
whole numbers of paise or units:

| Source   | IR                       |
| -------- | ------------------------ |
| `a <= b` | `b >= a`                 |
| `a > b`  | `a >= b + 1`             |
| `a < b`  | `b >= a + 1`             |
| `a = b`  | `a >= b and b >= a`      |

For money, `+ 1` adds one paisa, so `cart > 999` becomes `subtotal >= 999.01`.

## The three kinds of step

| Step                                | Meaning                                                          |
| ----------------------------------- | ---------------------------------------------------------------- |
| `x = value`                         | Set a variable                                                   |
| `if A: r = take amount off x`       | If offer A is used, `r = min(amount, x)`, then `x = x - r`. Otherwise `r = 0` |
| `if A: r = return amount, paid by f`| If offer A is used, `r = amount`. Otherwise `r = 0`              |

The `min` in the second step is what keeps every price at zero or above (rule M6).

The steps always appear in this order: product lines, stage 1, `cart`, stage 2, stage 3,
`paid`, stage 4, results. The results are `shopCashback`, `partnerCashback`, `profit` and
`customerCost`.

## Expressions and types

An expression is a constant, `quantity(product)`, `day`, a variable, or an operator with
two operands. Every expression has the type money, quantity, percent or day. All variables
hold money. These are the only legal operations:

| Operation              | Types                          | Result   |
| ---------------------- | ------------------------------ | -------- |
| `a + b`                | money, money                   | money    |
| `a - b`                | money, money                   | money    |
| `min(a, b)`            | money, money                   | money    |
| `a * b`                | quantity, money                | money    |
| `percentOf(a, p)`      | money, percent                 | money    |
| `a + b`                | quantity, quantity             | quantity |
| `a * b`                | quantity, quantity             | quantity |
| `div(a, b)`            | quantity, quantity             | quantity |

`percentOf` and `div` round down. `src/ir/check.ts` checks these types, and also checks
that every variable is set before it is used. A failure there means that the compiler has
a bug, not that the shop owner made a mistake.

## Example

`WRITE12` gives 12% off pens and notebooks, with a cap of 40 for both together:

```text
if WRITE12: discount.WRITE12.pen = take min(percentOf(line.pen, 12%), 40.00) off line.pen
if WRITE12: discount.WRITE12.notebook = take min(percentOf(line.notebook, 12%), (40.00 - discount.WRITE12.pen)) off line.notebook
```

The second step may use only the part of the cap that the first step left. This is the
sharing rule B1.
