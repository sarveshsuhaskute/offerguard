# The optimizer

The optimizer makes the IR shorter without changing any price. The generated code becomes
easier to read, and the solver gets fewer formulas. To see it work on a program that needs
every pass, run:

```bash
npm run show -- examples/10-optimizer-demo.offer
```

## Pass 1: constant folding

Parts of an expression that are already known are calculated by the compiler.

| Before                                   | After                            | Rule                |
| ---------------------------------------- | -------------------------------- | ------------------- |
| `2 + 2`                                  | `4`                              | Both sides known    |
| `div(q, 4) * 1`                          | `div(q, 4)`                      | `x * 1` is `x`      |
| `(div(q, 4) * 2) * 200.00`               | `div(q, 4) * 400.00`             | Join two constants  |
| `0.00 + x`, `x + 0.00`, `x - 0.00`       | `x`                              | Adding nothing      |
| `percentOf(x, 100%)`                     | `x`                              | All of `x`          |

Folding uses the same `calculate` function as the IR evaluator, so it rounds in the same
way.

## Pass 2: simplifying conditions

Each condition is a tree, and these rules are applied to the whole tree:

| Before                                | After                          | Rule                       |
| ------------------------------------- | ------------------------------ | -------------------------- |
| `not (a and b)`                       | `not a or not b`               | De Morgan                  |
| `not (a or b)`                        | `not a and not b`              | De Morgan                  |
| `not (x >= 500)`                      | `499 >= x`                     | Whole numbers              |
| `x + 2 >= 5`                          | `x >= 3`                       | Constants to one side      |
| `a and (b and c)`                     | `a and b and c`                | Remove needless nesting    |
| `a or a`                              | `a`                            | Repeated parts             |
| `a and (always true)`                 | `a`                            | Leave out what adds nothing |
| `a or (always true)`                  | always true                    | One part decides           |

After this, no `not` is left. A condition that is always true is removed, such as
`subtotal >= 0.00`. A condition of the form `a and b` is split into two, because an offer
needs all of its conditions anyway, and each half may be equal to a condition of another
offer.

## Pass 3: merging conditions and conflicts

- Equal conditions are merged. If two offers both need `subtotal >= 1000.00`, it is
  calculated once.
- A condition is left out if a stricter one of the same offer covers it. With
  `subtotal >= 900.00`, there is no need to test `subtotal >= 500.00`.
- `A not with B` and `B not with A` mean the same, so one of them is removed.

## Pass 4: offers that can never apply

An offer is removed if one of its conditions can never be true, or if two of them contradict
each other, such as `quantity(shirt) >= 3` and `1 >= quantity(shirt)`. For a single condition, we calculate
the lowest and highest possible value of each side. This is called *range analysis*.

For example, with at most 4 robots at 600 and 4 kites at 200, the subtotal is between 0 and
3200. The condition `subtotal >= 5000.00` can never be true.

The calculated ranges may be too wide but never too narrow, so an offer is removed only
when this is certain. Dates never remove an offer, because the compiler does not know
today's date (rule V4).

A removed offer leaves zeros in later sums, so the expressions are folded once more.

## How we know that it is correct

- The IR type checker runs again on the optimized IR.
- `tests/optimizer.test.ts` prices every cart and every set of offers of 300 random
  programs before and after optimizing. All results must be equal, and a removed offer must
  never have been allowed.
- The verifier and the generated code both use the optimized IR, and both are compared with
  brute force, which uses no IR at all.
