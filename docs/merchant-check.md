# Check order patterns locally

Use Python 3.9 or later from the repository root. No packages, network access, wallet or account are required. The script opens the specified files read-only, processes them in memory and prints one JSON object with seven counts. It does not scan directories or save a report.

Try the fictional example without any files.

```sh
python3 research/merchant.py --demo
```

```json
{"orders": 2, "singleSkuOrders": 1, "multiSkuOrders": 1, "affiliateOrders": 1, "refundOrders": 1, "mixedRefundOrders": 1, "mixedWithAffiliate": 1}
```

For your own check, use the original XLSX exports from a single shop. Keep them outside the repository. Replace the example paths with local paths on your machine.

```sh
python3 research/merchant.py "/private/path/statement.xlsx" "/private/path/more.xlsx"
```

The output omits paths, IDs, dates, names and money. File paths may still appear in your shell history or process list. Small counts can reveal information about individuals. Review any figures before sharing them.

## What one shop actually found

We ran this check locally against two overlapping TikTok Shop settlement exports from one shop. We also read the underlying worksheet cells independently and counted exact order and SKU pairs. The two exports covered the same order rows. We excluded non-order entries and counted each order once.

| Observed in the supplied statements | Orders |
| --- | ---: |
| Distinct orders | 14 |
| One SKU | 14 |
| Multiple SKUs | 0 |
| Any nonzero affiliate field | 0 |
| Any nonzero refund subtotal | 0 |
| Mixed refund outcome with affiliate activity | 0 |

**We would keep the current process for this sample.** These orders give no evidence that this shop needs per-item commission escrow. One SKU can include several units. The statements cannot rule out returns outside this export or fees booked elsewhere. They cannot establish physical receipt, customer adoption or willingness to pay. Only these aggregate counts were approved for publication. The source files are private, so others can verify the method on their own exports or the synthetic fixtures, without being able to reproduce this particular sample from the repository.

The [six-fee example](https://stetang98.github.io/hemline/mandate.html) is an intentionally different scenario, created to test the rule on Stellar. None of the shop’s orders was sent to the chain.

## What would justify a pilot?

First find mixed-refund orders with nonzero affiliate activity. A merchant would then reconcile each fee to a settled order line and a warehouse receipt. Where IDs or quantities cannot be mapped, leave the decision with the existing process. Before asking anyone to deposit funds, let a creator and an independent operator review the proposed desk identity and replay past decisions side by side. Count unmatched lines, approvals missed by the deadline and disagreements that would have changed a payout. If no payout would change, there is little reason to take on escrow or key management.

## Reading the counts

Each matching order counts once across all supplied files. Counts overlap.

| Field | What it counts |
| --- | --- |
| `orders` | Distinct order IDs in rows whose Type equals `Order` exactly |
| `singleSkuOrders` | Orders with one distinct SKU ID |
| `multiSkuOrders` | Orders with two or more distinct SKU IDs |
| `affiliateOrders` | Orders with a nonzero value in any of the five affiliate fields on any SKU |
| `refundOrders` | Orders with a nonzero refund subtotal on any SKU |
| `mixedRefundOrders` | Orders with a nonzero refund subtotal on one SKU and an explicit zero on another |
| `mixedWithAffiliate` | Mixed orders with affiliate activity on any SKU, including a SKU with zero refund subtotal |

Either sign counts as nonzero. Offsetting commissions still count. An affiliate commission refund alone does not establish a buyer refund. These figures describe entries in the supplied sample. A zero only means the exported field was zero. The data cannot establish whether goods were kept or returned, whether a refund was partial or final, or which SKU caused a commission change. Missing periods can change the counts.

## Required export

Use the worksheet `Order details` with these exact headings in row 1. Column order and additional columns do not matter.

- `Type`
- `Order/adjustment ID`
- `SKU ID`
- `Affiliate Commission`
- `Affiliate partner commission`
- `Affiliate Shop Ads commission`
- `Affiliate commission deposit`
- `Affiliate commission refund`
- `Refund subtotal after seller discounts`

The reader uses cell references even if the worksheet dimension is wrong. It supports shared and inline strings. It skips adjustments and other row types. IDs must be nonblank and are compared as exact strings. Resaving in a spreadsheet editor may already have rounded long IDs or removed leading zeros.

Each order row needs six explicit numbers. Blank cells, formulas, errors, currency symbols and thousands separators are unsupported. Values are compared as exact decimals. Repeated order and SKU pairs with the same six values count once, even across overlapping files. If any value differs, the entire run fails. The reader cannot distinguish separate events for the same pair from revisions. Check the source exports before retrying and avoid deleting conflicting rows to force a result.

Use trusted, unencrypted XLSX exports with standard Excel XML parts. Limits are 32 MiB per archive, 1,024 ZIP entries per archive, 64 MiB per uncompressed part and 256 MiB uncompressed across the run, including unused parts. XML with DTDs is unsupported. A failed check exits with a generic message on standard error and no partial counts. Check the headings, required values, overlapping statements and file sizes locally.

Run the synthetic workbook tests with `python3 -B -m unittest research.test_merchant`.
