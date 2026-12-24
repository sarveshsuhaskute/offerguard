# The verifier

The verifier answers one question: can any allowed order have a profit below the required
profit? It does not try orders one by one. It describes all of them with formulas and asks
the Z3 solver.

## Unknowns

| Unknown          | Type    | Meaning                          |
| ---------------- | ------- | -------------------------------- |
| `quantity.shirt` | integer | Units of a product in the cart   |
| `used.SALE20`    | boolean | Is this offer used on the order? |
| `day`            | integer | The date, as days since 1970     |

## From IR to formulas

Each IR variable becomes a formula over the unknowns. For Campus Tees:

```text
line.shirt      = quantity.shirt * 100000
discount.SALE20 = if used.SALE20 then min(line.shirt * 20 div 100, line.shirt) else 0
cart            = line.shirt - discount.SALE20
...
profit          = paid - shopCashback - totalCost
```

The rules about orders become constraints:

| Rule                | Constraint                                              |
| ------------------- | ------------------------------------------------------- |
| Cart limits         | `0 <= quantity.shirt <= 5`, and at least one unit       |
| Eligibility         | `used.A` implies each condition of A, including `and`, `or` and `not` |
| `A not with B`      | `not (used.A and used.B)`                               |
| Coupon limit        | The number of used coupons is at most the limit         |

Every multiplication and division has a constant on one side, so this is *linear integer
arithmetic*. Z3 has a complete method for it. All numbers are exact integers.

## Two questions

1. **Is there an allowed order with `profit < required`?** If Z3 answers *unsat*, no such
   order exists, and this is the proof behind SAFE. If it answers *sat*, it also gives an
   order, so the result is UNSAFE. If it runs out of time, the result is UNKNOWN.
2. **Which order has the lowest profit and, among those, the fewest units?** Z3's
   optimizer minimizes the profit first and the number of units second.

The verdict depends only on the first question. The time limit covers both together.

## Checks on the answer

We do not simply trust the answer:

- The order found by Z3 is priced again with the IR evaluator. The profit must be equal.
- Every unsafe order is replayed through the generated checkout code. The profit must match
  to the paisa.
- The two questions must agree with each other.

If any of these fails, the compiler stops with an internal error instead of printing a
result. These checks cannot notice an order that Z3 never considered. For that, 600 random
programs are compared with the brute-force checker in `tests/random/`.

## Time and memory

Z3 stops by itself at the time limit. If it does not, for example because it ran out of
memory, `src/verifier/z3.ts` stops it by force and the result is UNKNOWN. All programs
share one Z3 context. Each new context would keep about 10 MB, and Z3 would run out of
memory after about 200 programs.

## Suggested fixes

For an UNSAFE program, `src/fixes/suggest.ts` first changes one line of the source and checks
the result. It looks only at the offers responsible for the worst order, and tries:

1. a `not with` rule between every two of them,
2. a smaller amount in each `give`, looking for the largest whole amount that is safe,
3. a minimum cart value for each offer, looking for the smallest whole value that is safe.

The two searches for a number use binary search. Every changed program goes through the
whole compiler and the verifier again, and only SAFE ones are shown.

**Combining changes.** If no single change is enough, we look for one combination:

1. Lower every offer that loses money even when it is the only offer.
2. As long as some order still loses, take the two offers that cost the most on it, and add a
   `not with` rule between them.
3. Leave out every change that turns out not to be needed.

A combination with more than 4 changes is not shown.

**Known losing orders.** Asking Z3 about every change would be slow. We therefore remember
every losing order found so far. A changed program is first tried on those, which takes
almost no time. If one of them still loses money, the change is rejected. Only a program
that survives all of them goes to Z3, and a new losing order from Z3 joins the list.

**Limits of the search.**

- Some programs get no fix. For example, `buy 1 get 1 free` has no amount to lower, so
  nothing is found if it loses money in every cart.
- Binary search assumes that a smaller discount is never worse for the shop. This can fail
  in unusual programs. If shop-funded cashback adds up to more than 100%, for example, the
  shop loses more when the customer pays more. The fix shown is always verified, but we do
  not claim that its amount is the largest possible one.

## What SAFE does not cover

A SAFE result holds for one order within the stated limits, under the rules in
`docs/semantics.md`. It relies on Z3 and on our translation being correct. The translation
is tested heavily, but it is not itself formally proved.
