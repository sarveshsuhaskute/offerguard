# Example programs

We wrote these programs to show the features of OfferLang. They were not collected
from real shops.

`expected.json` stores the full worst-case bill of each program, in paise. Later
milestones must reproduce it.

| File                         | Shows                                  | Verdict | Lowest profit | Worst cart                   |
| ---------------------------- | -------------------------------------- | ------- | ------------: | ---------------------------- |
| `01-campus-tees.offer`       | The main example                       | UNSAFE  |          -115 | 1 shirt, all three offers    |
| `02-campus-tees-fixed.offer` | `not with` as a fix                    | SAFE    |            20 | 1 shirt, SALE20 + WALLET10   |
| `03-book-corner.offer`       | `min cart`, `cap`                      | SAFE    |           100 | 1 novel, READ15              |
| `04-coffee-house.offer`      | `buy X get Y free`                     | UNSAFE  |          -100 | 6 beans, both offers         |
| `05-festival-weeks.offer`    | `starts` and `ends`                    | SAFE    |           100 | 1 lamp, NEWYEAR              |
| `06-clearance-lamp.offer`    | Partner cashback, strict verifier      | UNSAFE  |          -150 | 3 lamps, CLEARANCE           |
| `07-two-coupons.offer`       | `limit coupons`                        | UNSAFE  |           -20 | 1 backpack, both coupons     |
| `08-stationery.offer`        | Offers on some products, paise         | SAFE    |         25.36 | 1 pen, WRITE12 + UPI3        |
| `09-below-cost.offer`        | A loss with no offer used              | UNSAFE  |           -80 | 2 chargers, no offers        |
| `10-optimizer-demo.offer`    | Work for every optimizer pass          | UNSAFE  |           -40 | 4 kites, KITES               |
| `11-bundle-deals.offer`      | Nested conditions after `when`         | SAFE    |           100 | 1 hat, no offers             |

`large/large-shop.offer` is too big for brute force. Use it with a time limit of 0.1 seconds
to see UNKNOWN.

These two are rejected with several errors in one run:

| File                | Rejected by       | Errors |
| ------------------- | ----------------- | -----: |
| `bad-syntax.offer`  | Parser            |      3 |
| `bad-meaning.offer` | Semantic analysis |      5 |
