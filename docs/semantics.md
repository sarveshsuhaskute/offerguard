# OfferLang semantics

This document fixes the exact meaning of an OfferLang program. The brute-force
checker, the Z3 verifier and the generated checkout code must all follow it. If
two of them disagree, this document decides which one is wrong.

Rules are numbered (M1, S1, ...) so that code comments and tests can refer to them.
Rules marked **[chosen]** were not fixed by the project brief. We picked them, and
section 11 gives the reasons.

## 1. Money and numbers

- **M1** Money is a whole number of paise. 1 rupee = 100 paise.
- **M2** Programs write money in rupees, with at most two decimal places:
  `price 1000` is 100000 paise and `price 99.5` is 9950 paise. **[chosen]**
- **M3** The digits are converted to paise directly. No floating point is used
  anywhere. In our TypeScript code money is always a `bigint`. **[chosen]**
- **M4** A percentage is a whole number from 1 to 100. **[chosen]**
- **M5** `P% of A` means `floor(A * P / 100)`, in paise. It is the *discount* or the
  *cashback* that is rounded down, not the price that remains.
- **M6** A price never goes below zero. A discount larger than the amount it is taken
  from is reduced to that amount.

## 2. Shop, products and cart

- **P1** A program has exactly one `shop` block and at least one product. Blocks can
  come in any order, and a name can be used before it is declared. **[chosen]**
- **P2** A product has a price above zero and a cost of zero or more. A price below
  the cost is legal. The verifier reports the loss like any other. **[chosen]**
- **P3** A cart gives each product a whole quantity from 0 to the limit in
  `limit quantity N per product`.
- **P4** `limit quantity` is compulsory, because a proof must state the limits it
  covers. **[chosen]**
- **P5** Empty carts are ignored by the verifier and rejected by checkout.
- **P6** Checkout also rejects a quantity above the limit. The proof says nothing
  about such carts. **[chosen]**
- **P7** `require profit >= M` sets the lowest profit allowed on one order. If it is
  missing, M is 0. **[chosen]**
- **P8** Products and offers share one set of names, so no two of them can have the same
  name. Names are case-sensitive. **[chosen]**

## 3. Offers

An offer has a **type** and an **action**.

| Type        | Meaning                                                        |
| ----------- | -------------------------------------------------------------- |
| `automatic` | A discount that needs no code                                  |
| `coupon`    | A discount that counts towards the coupon limit (rule C3)      |
| `cashback`  | Money returned to the customer after payment                   |

| Action                              | Allowed for         | Stage |
| ----------------------------------- | ------------------- | ----- |
| `give P% off <products>`            | automatic, coupon   | 1     |
| `give M off <products>`             | automatic, coupon   | 1     |
| `buy X get Y free on <products>`    | automatic, coupon   | 1     |
| `give P% off cart`                  | automatic, coupon   | 2     |
| `give M off cart`                   | automatic, coupon   | 3     |
| `give P%`                           | cashback            | 4     |
| `give M`                            | cashback            | 4     |

- **O1** The action decides the stage. The type does not. So a coupon for `10% off
  cart` runs in stage 2, and an automatic `50 off cart` runs in stage 3. **[chosen]**
- **O2** An offer has exactly one type and one action, and is used at most once per
  order.
- **O3** `cap M` limits what the offer gives away on one order to M. It is allowed
  only on percentage actions, including cashback. **[chosen]**
- **O4** Cashback must say `funded by shop` or `funded by partner`. Partner-funded
  cashback costs the shop nothing. Other types cannot use `funded by`. **[chosen]**
- **O5** Cashback is a percentage of the whole amount paid, or a flat amount. It cannot be
  limited to certain products. **[chosen]**
- **O6** Each clause can appear at most once in a block, and a name at most once in a
  list. The names after `not with` go in one list. **[chosen]**
- **O7** Discounts and caps are above zero. Quantity limits, coupon limits, X and Y are 1 or
  more. `min cart`, `cost` and the required profit can be 0. **[chosen]**

## 4. When an offer is eligible

An offer is eligible for a cart on a date when all of these hold:

- **E1** The date is on or after `starts` and on or before `ends`. Both days are
  included. A missing `starts` or `ends` means no limit on that side.
- **E2** The cart subtotal is at least `min cart M`. The **subtotal** is the sum of
  `price * quantity` over the whole cart, before any discount. **[chosen]**
- **E3** For `give ... off <products>`, the cart has at least one listed product.
- **E4** For `buy X get Y free`, some listed product has quantity X + Y or more.

- **E5** The condition after `when` is true. In it, `cart` means the subtotal of E2, and
  `quantity shirt` means the units of shirt in the cart. **[chosen]**

Eligibility never depends on which other offers are used, because E2 and E5 look only at the
cart before discounts.

### Conditions

- **W1** From the loosest to the tightest, the operators are `or`, `and`, `not`, the
  comparisons (`>=`, `<=`, `>`, `<`, `=`) and `+`. Brackets change the order. So
  `a or b and not c` means `a or (b and (not c))`. **[chosen]**
- **W2** `cart` is money and `quantity shirt` is a quantity. Money can be added to or
  compared with money only, and a quantity with a quantity only. `and`, `or` and `not` need
  conditions on their sides, not amounts. **[chosen]**
- **W3** A plain number takes the type of what it is used with. In `cart >= 500` it is 500
  rupees, and in `quantity shirt >= 2` it is 2 units. A comparison of two plain numbers is
  an error, because it says nothing about the order. **[chosen]**

## 5. Allowed combinations

A combination is any set of offers, including the empty set. It is allowed when:

- **C1** Every offer in it is eligible for the cart on the same date.
- **C2** No two offers in it are joined by `not with`. The rule works in both
  directions, even if only one of the two offers states it.
- **C3** It has at most one coupon. `limit coupons N per order` changes this number.
- **C4** Every offer may be left out, including automatic ones. The brief asks for
  every allowed combination, so the verifier does not assume that any particular
  offer is always used.

## 6. Calculating the bill

Checkout keeps one amount per product, called the **line**. It starts at
`price * quantity`. The offers of the combination then run in this order. Within a
stage they run in the order they are declared in the program.

- **B1 Stage 1, product offers.** They change the lines of the listed products.
  - `give P% off <products>`: each listed line loses `P% of line`, rounded separately.
  - `give M off <products>`: M rupees are taken once per order, not once per unit.
    **[chosen]**
  - If M or the `cap` must be shared between several lines, it is used up in product
    declaration order: the first line takes as much as it can, and the rest goes to
    the next line. **[chosen]**
  - `buy X get Y free on <products>`: each listed product is handled separately.
    `free = floor(quantity / (X + Y)) * Y`. The line loses `free * price`, using the
    original price, but never goes below zero. **[chosen]**
- **B2** The lines are added up. From here there is a single cart amount.
- **B3 Stage 2, cart percentage offers.** Each one takes `P% of` the amount left by
  the previous one, reduced to its `cap` if it has one.
- **B4 Stage 3, flat cart discounts.** Each one takes M rupees, or the whole amount
  if less than M is left.
- **B5** The amount left is the **amount paid**.
- **B6 Stage 4, cashback.** Each cashback is `P% of` the amount paid, reduced to its
  `cap`. A flat cashback of M is M rupees, or the whole amount paid if that is less.
  Every cashback uses the same amount paid. One cashback does not reduce the
  next. **[chosen]**

## 7. Profit and customer cost

- **R1** `total cost = sum of cost * quantity`. Free units also cost the shop money.
- **R2** `profit = amount paid - shop-funded cashback - total cost`
- **R3** `customer cost = amount paid - all cashback`, both shop-funded and
  partner-funded. **[chosen]**

## 8. What the verifier answers

The verifier looks at every non-empty cart within the limits, every date, and every
allowed combination.

- **V1 SAFE**: the lowest profit is at least the required profit. The report states
  the limits and the lowest profit.
- **V2 UNSAFE**: some cart has a profit below the required profit. The report shows a
  cart with the lowest profit. Among those it shows one with the fewest units in
  total. If several are still tied, any of them may be shown. **[chosen]**
- **V3 UNKNOWN**: the solver stopped before finishing. It is never shown as SAFE.
- **V4** The date is part of the search. The compiler never reads today's date, so
  the same program always gives the same answer. **[chosen]**
- **V5** The report lists only offers that took money from the shop on that order.
  Leaving out the others, such as a discount of 0 or partner-funded cashback, does not
  change the profit. The listed offers are called responsible for the loss. If there are
  none, the products in the cart are responsible. **[chosen]**
- **V6** The verifier first decides if any order is below the required profit, and then
  looks for the lowest profit. If time runs out in between, the verdict is still certain,
  and the report says that the lowest profit was not found. **[chosen]**

## 9. What checkout does

- **K1** Input is a cart and a date. Checkout assumes the customer can use every
  eligible coupon. **[chosen]**
- **K2** It tries every allowed combination and picks the lowest customer cost (R3).
- **K3** Ties go to the combination with fewer offers. If still tied, compare the two
  sets of offers in declaration order. The set containing the first offer that is not
  in both sets wins. **[chosen]**
- **K4** Checkout also rejects products it does not know, and dates that are not written
  YYYY-MM-DD. **[chosen]**

**The verifier is stricter than checkout.** The verifier checks every allowed
combination, but checkout uses only the cheapest one for the customer. If all
cashback is shop-funded, then `profit = customer cost - total cost`, so for any cart
the cheapest combination is also the one with the lowest profit, and both agree. With
partner-funded cashback they can differ. Section 10, example D, shows a program that
is UNSAFE although checkout would not pick the losing combination by itself. The
opposite mistake cannot happen: if the verifier says SAFE, checkout cannot lose money
within the limits, because the combination it picks was one of those checked.

## 10. Worked examples

All amounts are in rupees unless stated.

### A. The Campus Tees loss

`shirt` has price 1000 and cost 700. The cart is 1 shirt, and SALE20, WELCOME and
WALLET10 are all used.

| Step                          | Change | Amount |
| ----------------------------- | -----: | -----: |
| Subtotal                      |        |   1000 |
| SALE20, 20% off cart          |   -200 |    800 |
| WELCOME, 150 off cart         |   -150 |    650 |
| **Amount paid**               |        |    650 |
| WALLET10, 10% of 650          |    -65 |    585 |
| Total cost                    |   -700 |   -115 |

The profit is -115. If WELCOME is `not with SALE20`, the lowest profit comes from
1 shirt with SALE20 and WALLET10: 1000 - 200 - 80 - 700 = 20.

### B. Rounding

A pen has price 99.99, which is 9999 paise. The cart is 1 pen.

- 15% off: 9999 * 15 / 100 = 1499.85, so the discount is 1499 paise and 8500 is left.
- 7% cashback: 8500 * 7 / 100 = 595 paise exactly.
- 7% cashback without the discount: 9999 * 7 / 100 = 699.93, so 699 paise.

### C. Declaration order matters

A mug has price 300. The cart is 2 mugs. The offers are `50% off mug` and
`buy 1 get 1 free on mug`.

- 50% first: 600 - 300 = 300, then one free mug takes 300 off. The customer pays 0.
- Free mug first: 600 - 300 = 300, then 50% takes 150 off. The customer pays 150.

### D. The verifier is stricter than checkout

A lamp has price 1000 and cost 800. `CLEARANCE` gives 25% off the cart. `BANK40` is
40% cashback funded by a partner, and is `not with CLEARANCE`. The cart is 1 lamp. The limit is
1 lamp per order here. `examples/06-clearance-lamp.offer` allows 3, so its worst loss is
150.

| Combination | Paid | Cashback | Customer cost | Profit |
| ----------- | ---: | -------: | ------------: | -----: |
| none        | 1000 |        0 |          1000 |    200 |
| CLEARANCE   |  750 |        0 |           750 |    -50 |
| BANK40      | 1000 |      400 |           600 |    200 |

Checkout picks BANK40 and the shop earns 200. The verifier still reports UNSAFE with a
loss of 50, because CLEARANCE alone is an allowed combination. A customer who does not
use the bank offer would get it.

## 11. Why we chose these rules

| Rule   | Reason |
| ------ | ------ |
| M2, M3 | Two decimals are exactly paise. `bigint` has no fractions, so a rounding bug cannot appear by accident. |
| M4     | Whole percentages keep every formula at one division by 100. |
| P1     | The parser reports more useful errors if it does not also enforce block order. |
| P2     | Selling below cost can be deliberate, and the verifier already detects it. |
| P4, P6 | A proof for 5 units says nothing about 6 units, so checkout must refuse 6. |
| P7     | "No order may lose money" is the natural default. |
| P8     | A name on a bill or in an error message then always means one thing. |
| O1     | The brief lists "cart percentage offers" and "flat coupons" but not percentage coupons or flat automatic offers. Going by action gives each one exactly one place. |
| O3     | A cap on a flat amount only repeats that amount, so it is almost certainly a mistake. |
| O4     | The funder changes the profit, so guessing it would be dangerous. |
| O5     | The amount left after cart discounts belongs to the whole cart. Splitting it back into products would need another rounding rule. |
| O6     | A repeated clause is nearly always an editing mistake, and picking one silently would be a guess. |
| O7     | An offer that gives nothing, or a limit of 0, has no useful meaning. |
| E2     | The answer does not depend on which other offers were applied first. |
| E5     | `cart` then means the same in `when` as in `min cart`. |
| W1     | This is the order used in most programming languages. |
| W2, W3 | Comparing rupees with units is always a mistake, and the compiler can find it. |
| B1     | A fixed sharing order needs no extra rounding. Using the original price for free units avoids dividing by the quantity, which would make the solver's formulas non-linear. |
| B6     | The brief defines cashback on the amount after discounts, and cashback is not a discount. |
| R3     | Customers see any cashback as money saved, whoever funds it. |
| V2     | The brief asks for the smallest cart. We measure size in units because that is easy to see on a bill. |
| V4     | A proof should not become outdated overnight. |
| V5     | Offers that changed nothing should not be blamed. |
| V6     | A losing order is proof of a loss, even if a worse one might exist. |
| K1, K3 | Generated code must give one definite answer for each cart. |

## 12. Not supported

Free items of a different product, different quantity limits for
different products, taxes, shipping, and limits on how many orders a customer can
place. The verifier checks one order at a time.
