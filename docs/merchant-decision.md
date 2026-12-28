# Merchant decision

**No-go.** A normal affiliate ledger beats full-price escrow on the six published rows in `src/orders.csv`.

`compare` in `src/policy.ts` uses `floor(cents × basis points / 10,000)`. Three carts total $342.00 gross and $45.40 of fees. Baseline is the longest window on the order (30, 30, and 14 days). Deadline is `min(baseline, max(floor, item window))`. Whole-cart uses the baseline and matches a 30-day floor here. Lines with no refund are $230.00 gross and $30.60 of fees, so the merchant remainder is $199.40. Only the cap ($48.00, 7 days, fee $4.80) and the pin ($30.00, 3 days, fee $3.00) can move early. A day-12 refund of $72.00 fits every schedule. A day-10 refund of $40.00 does not.

Weighted days divide fee-dollar-days by all $30.60 of kept fees. Gross locked dollar-days run to the refund day when that refund is strictly before the deadline, and to the deadline otherwise.

| Schedule | Fees forward | Days | Fee-dollar-days | Gross dollar-days | Refund after release |
| --- | ---: | ---: | ---: | ---: | --- |
| Item terms | $7.80 | 4.7 | $143.40 | $4,850.00 | $40.00 gross, $4.00 fee |
| 11-day floor | $7.80 | 3.3 | $100.20 | $5,402.00 | none |
| Whole cart | $0.00 | 0.0 | $0.00 | $6,404.00 | none |

Quotients are 14,340/3,060 and 10,020/3,060. Average gross lock is 14.18, 15.80, and 18.73 days. Item terms free $1,554.00 of gross dollar-days versus the cart. The 11-day floor keeps $1,002.00 of that and $100.20 of fee-dollar-days, with the tee still escrowed on day 10. Cutting the cap from 11 to 7 days and the pin from 11 to 3 saves $552.00 more gross dollar-days and $43.20 of fee-dollar-days. Fee columns match `compare` at floors 0, 11, and 30. A second integer pass matched them. Gross dollar-days use those deadlines on full price.

**Hypothetical.** The rows are the bundled sample, not a store extract and not a payout. Eligible means a caller may settle. Dollar-days are not interest. Cost of capital, retention, support, price, and adoption are absent.

**Seller-only refunds.** Only the merchant can refund a full line, and only before the deadline. Anyone may then settle the fixed split. There is no dispute and no clawback. Item terms can pay the $4.00 tee fee before day 10. Returning $40.00 then uses merchant cash, and the creator keeps the fee. A refusal leaves no on-chain refund. The other two schedules still escrow that $40.00 on day 10. A lost merchant key ends the same way.

**Decision.** Do not replace the affiliate ledger. A fee-only reserve for the same days locks $692.20, $747.40, and $847.60 dollar-days and leaves the remainder liquid ($4,157.80, $4,654.60, and $5,556.40). The table’s prize is $143.40 of fee-dollar-days on $7.80 of fees. A SKU-level commission tool already targets that and does not hold the $199.40 remainder. The 11-day floor beats whole-cart and still loses to the fee-only reserve. Item terms are worse: $43.20 of extra fee-dollar-days against an unfunded $40.00 return. Reopen only if a consenting merchant replays its own anonymized orders and accepts seller-funded late refunds in writing. Adoption is not guaranteed.
