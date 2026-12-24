# Code generation and brute-force checking

## From IR to checkout code

Each IR step becomes one short piece of TypeScript. The generator decides nothing about
prices. The order of offers, the caps and the rounding all come from the IR.

| IR                                             | Generated code                                       |
| ---------------------------------------------- | ---------------------------------------------------- |
| `paid = cart`                                  | `const paid = cartAmount;`                           |
| `if A: discount.A = take 150.00 off cart`      | `const discount$A = used.has("A") ? min(150_00n, cartAmount) : 0n;` then `cartAmount -= discount$A;` |
| `if B: cashback.B = return percentOf(paid, 10%), paid by shop` | `const cashback$B = used.has("B") ? percentOf(paid, 10n) : 0n;` |
| `c1: subtotal >= 999.00`                       | `const c1 = subtotal >= 999_00n;`                    |

The generated file exports two functions:

- `checkout(cart, date)` tries every allowed combination and returns the bill that costs
  the customer least (rules K1 to K4).
- `priceWith(cart, offers)` runs the pricing steps with exactly the given offers. The
  verifier's losing carts are replayed through it.

IR names such as `line.pen` become `line$pen`, because TypeScript does not allow a dot in a
name. OfferLang names cannot contain `$`, so two names can never clash.

There is also a native back end that writes ARM64 assembly. See `docs/native.md`.

## The brute-force checker

`src/bruteforce/bruteforce.ts` tries every cart, every important date and every allowed
combination, and remembers the lowest profit. It is slow but simple, so it is easy to
trust. We use it to test the faster parts of the compiler.

It is written from `docs/semantics.md` and does not use the IR. A mistake in lowering or
in the code generator therefore shows up as a difference. It does share the lexer, parser
and semantic analysis with the rest, so a mistake there would not show up this way. Those
phases have their own tests.

**Dates.** It does not try every day of the year. If some offers are all active on one day,
they are also all active on the latest of their start dates or, if none of them has a
start date, on the earliest of their end dates. Trying every start and end date is enough.

**Cost.** With `p` products and a limit of `n`, there are `(n + 1)^p - 1` carts. Ten
products with a limit of 5 already give about 60 million carts, each with many
combinations. This is why the real verifier uses a solver.

## Tests

- `tests/optimizer.test.ts` runs the IR before and after optimizing on 300 random programs.
  Every price and every allowed combination must stay the same.
- `tests/random/fixes.test.ts` lets brute force check every fix suggested for 60 random
  unsafe programs.
- `tests/codegen.test.ts` compares the generated code with brute force on 400 random
  programs: every cart, every important date and every allowed combination.
- `generated/` holds the output for every example. The generated tests run together with
  ours, and a test checks that the folder is up to date. After changing the generator, run
  `npm run generate-examples`.
