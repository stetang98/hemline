# How often does one product in a basket have a matching cancellation?

**502 of 14,549 eligible purchases (3.45%)** at one UK online retailer had a cancellation that matched exactly one distinct product within 30 days. The median time from sale to cancellation in those 502 purchases was **7.03 days**.

Another 118 purchases had matches for several products but fewer than the whole basket. Together, **620 purchases (4.26%)** had a mix of matched and unmatched products. Among purchases with exactly two products, the closest comparison to Hemline’s example, **10 of 610 (1.64%)** had one match.

Each product code (SKU) can represent multiple units. These are inferred links between accounting entries. A cancellation does not establish a physical return, and an unmatched product does not establish that the buyer kept it.

## Results by purchase

Each column counts the same 14,549 sales invoices once. Percentages include ambiguous baskets in the denominator.

| Products with matching cancellations  | Within 30 days | Within 7 days |
| ------------------------------------- | -------------: | ------------: |
| Exactly one                           |    502 (3.45%) |   274 (1.88%) |
| Several, fewer than all               |            118 |            52 |
| All                                   |             35 |            32 |
| None                                  |         13,677 |        14,133 |
| Ambiguous, excluded from match counts |            217 |            58 |
| **Total**                             |     **14,549** |    **14,549** |

The shorter window yields **326 mixed purchases (2.24%)**. The median lag for the 274 single-product matches was 3.88 days. The script searches again at seven days. An older competing sale may fall out of range, or a later cancellation may disappear, so an invoice can change categories.

## Source and method

Daqing Chen (2015), [Online Retail, UCI Machine Learning Repository, dataset 352](https://archive.ics.uci.edu/dataset/352/online+retail), [doi:10.24432/C5BW33](https://doi.org/10.24432/C5BW33), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). UCI describes a UK gift retailer with many wholesale customers and identifies a leading C on an invoice as a cancellation. We filtered and matched the public anonymized records to produce [aggregate counts and statistics](../evidence/retail.json).

### Which purchases qualify?

The script excludes 135,080 of 541,909 rows because they lack a customer ID. It requires a positive unit price and a stock code of five digits with an optional letter suffix to screen out postage, fees and adjustments. It keeps positive quantities on numeric invoices (396,337 rows) and negative quantities on C invoices (8,539 rows).

Each distinct stock code counts once per sale invoice. Of 18,402 sale invoices, 17,087 contain two or more products. The workbook runs from 1 December 2010 at 08:26 through 9 December 2011 at 12:50, to the nearest minute. Excluding 2,538 baskets whose last qualifying sale line falls after 9 November 2011 at 12:50 leaves **30 full days of follow-up** for every included basket.

### How does a cancellation match?

The workbook supplies no original invoice reference for these links. For each cancellation line, the script searches **all sales** for the same customer, stock code, exact decimal unit price and absolute quantity. A candidate sale must be strictly earlier and at most 30 days before the cancellation, including the exact 30-day boundary. Single-product and late invoices still compete as possible sources.

A match needs one candidate sale and just one possible cancellation for that sale product. Across both types of invoice, 9,145 invoice–product pairs have repeated rows. The script neither sums them nor picks a preferred copy. If either side of a possible link repeats a product, or any link has competing candidates in either direction, the whole sale basket counts as ambiguous even if a different product has a clean match.

### What could affect the result?

Earlier competing sales may be missing near the beginning of the file. Restricting the 30-day analysis to purchases with a further 30 days of history before their first sale line gives **451 of 13,288 (3.39%)** with exactly one match.

Matching can miss partial quantities, price changes and later cancellations. It can also pair unrelated entries, including corrections or repeat purchases. The figures describe one historical dataset and cannot establish causes, present-day prevalence, commissions, demand or adoption of Hemline.

## Reproduce locally

From the repository root, use Python 3.9 or later with only the standard library. The [script](../research/retail.py) streams the worksheet from the original local XLSX file. Keep the download and extracted workbook in the ignored `.tmp` directory.

```sh
mkdir -p .tmp
curl -fLsS 'https://archive.ics.uci.edu/static/public/352/online+retail.zip' -o .tmp/retail.zip
unzip -oq .tmp/retail.zip 'Online Retail.xlsx' -d .tmp
python3 research/retail.py '.tmp/Online Retail.xlsx' > .tmp/retail.json
diff -u evidence/retail.json .tmp/retail.json
```

An empty diff verifies the workbook SHA-256 and all reported aggregates. The script makes no network requests and emits no customer, invoice or product identifiers.
