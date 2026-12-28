# How many invoice lines could settle earlier, and which cancellations would miss the deadline?

In **3,720 mixed-term baskets**, **40,384 of 40,546 short-term lines** had no matching cancellation within 30 days. Those lines could become eligible for payout 9 to 23 days sooner. The other **162** had a match. A 7-day deadline would newly miss 59 of those matches, compared with 14 at 21 days.

| Item deadline | Days gained vs. cart | Unmatched lines eligible sooner | Matches still in time | Matches newly late |
| ---: | ---: | ---: | ---: | ---: |
| 7 days | 23 | 40,384 | 103 | 59 |
| 14 days | 16 | 40,384 | 115 | 47 |
| 21 days | 9 | 40,384 | 148 | 14 |

Each row replays the same lines against a cart held until its longest term, 30 days. A line counts once per distinct product code (SKU) on an invoice, regardless of quantity. The unmatched count stays constant because we fix the links over 30 days and exclude **every** matched line from that count. A match is newly late when **item deadline ≤ elapsed time < 30 days**. Equality is late under either policy. No short-term match fell exactly at day 30.

## Which lines get shorter terms?

We froze the rule before the **1 September 2011** holdout. Training uses sales through 1 August at 23:59, allowing the full 30-day matching window to end before the split. Of 10,483 multi-SKU invoices, 1,134 lacked that follow-up and 131 of the remaining 9,349 were ambiguous. This left 9,218 training baskets.

Of 3,327 observed SKUs, 1,501 appeared on at least **30 distinct training invoices**. Only the **1,040** with **zero matched cancellations** among those frequent SKUs get a shorter term. Everything else, including unseen products, gets 30 days. These are fixed illustrative thresholds. We did not calibrate them on the holdout.

## Which holdout baskets count?

Of 7,060 qualifying sales invoices starting 1 September, 456 had one SKU and 2,538 multi-SKU invoices lacked 30 days of follow-up. The workbook ends 9 December at 12:50, so the last qualifying sale line must fall by 9 November at 12:50. That leaves **4,066 baskets** with **102,251 lines**.

- **63 ambiguous baskets** (3,571 lines) receive no attribution.
- **223 all-long and 60 all-short baskets** (1,219 lines together) have identical cart and item deadlines.
- **3,720 mixed-term baskets** contain 97,461 lines. Of 471 matches, 309 fall on the 56,915 lines that keep their 30-day term. The table covers only the remaining 40,546 lines and their 162 matches.

## How reliable are the links?

We follow the [retail study](retail-study.md) filters and match negative C entries by customer, SKU, exact unit price and absolute quantity to a single strictly earlier sale within 30 days. Single-SKU and incomplete invoices still compete, including August sales near the split. Training sees only pre-split records. Competing links in either direction or a repeated SKU on either invoice of a possible link exclude the whole basket from training counts or holdout outcomes.

These are inferred accounting links at one historical retailer. Price changes, partial quantities, missing identifiers and later events can hide cancellations. Excluding ambiguous baskets can also bias the comparison. An unmatched line gives no evidence of retention. The data establish neither physical returns nor actual payouts, earnings or adoption.

## Reproduce

Daqing Chen (2015), [Online Retail, UCI Machine Learning Repository](https://archive.ics.uci.edu/dataset/352/online+retail), [DOI 10.24432/C5BW33](https://doi.org/10.24432/C5BW33), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We filtered and matched the records to produce [aggregate counts](../evidence/holdout.json).

Use the [workbook download instructions](retail-study.md#reproduce-locally) and Python 3.9+ with the standard library. From the repository root, run the synthetic tests and compare the [replay](../research/holdout.py) with the committed counts and workbook checksum. An empty diff indicates a match.

```sh
python3 -B -m unittest research.test_holdout
python3 -B research/holdout.py '.tmp/Online Retail.xlsx' | diff -u evidence/holdout.json -
```
