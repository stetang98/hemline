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
