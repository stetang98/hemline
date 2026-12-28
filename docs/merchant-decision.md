# When should a marketplace use item escrow?

**Start with a marketplace that already holds gross payments for one store at a time.** If the platform reserves the whole basket until the longest return window closes, one short-window item can strand proceeds for both a creator and the store. Hemline lets either party or a third party release that item independently.

**Keep a fee-only reserve for ordinary affiliate accounting.** It ties up much less capital. It also leaves the store to fund the rest of a refund and relies on the operator to pay commissions unless the fees themselves are escrowed. The extra cost of a funded on-chain refund makes sense only if a marketplace needs that reserve and independent execution.

**Both options run on Testnet.** In the [fee-only example](https://stetang98.github.io/hemline/desk.html?case=reserve), the store funds just $15.60 of commissions on an illustrative $120 basket. The remaining $104.40 never enters this escrow. The example compresses 30 and 11 days to 120 and 44 seconds. Only the fee amounts, creator addresses, windows and 100% allocations are in the quote. The original sale price, attribution and return evidence remain outside the contract.

## A decision on six fictional lines

The [sample](../src/orders.csv) has three carts worth $342.00, with $45.40 of potential fees. The longest return windows are 30, 30 and 14 days respectively. The buyer returns a $72 tote on day 12 and a $40 tee on day 10. The remaining items total $230, including $30.60 in creator fees. Only the cap and pin can move earlier.

| Schedule | Kept fees eligible sooner | Weighted days gained | Gross dollar-days held | Fee-only dollar-days held | Refund arriving after release |
| --- | ---: | ---: | ---: | ---: | --- |
| Whole cart | $0 | 0 | 6,404 | 847.60 | None |
| Item windows | $7.80 | 4.7 | 4,850 | 692.20 | $40 tee, including $4 creator fee |
| Item windows with 11-day minimum | $7.80 | 3.3 | 5,402 | 747.40 | None |

Try [For stores](https://stetang98.github.io/hemline/store.html). Select **Set minimum to 11 days**. This keeps the tee refundable on day 10 and frees 1,002 gross dollar-days compared with the whole-cart policy. The 11-day choice comes from these six rows. It illustrates the decision and cannot predict the next return.

- The [planner](../src/policy.ts) rounds each commission down to whole cents. For each item it takes the greater of its window and the selected minimum, capped at the longest window in that basket.
- A dollar-day is one dollar reserved for one day. Multiply each amount by the earlier of its refund day and deadline. The table assumes immediate settlement at eligibility. Fee-only dollar-days use the same calculation on just the commission. These figures measure capital tied up.
- The two accelerated fees gain 23 and 11 days on the default schedule. The weighted gain is `(4.80 × 23 + 3 × 11) / 30.60`. With the minimum, it is `(4.80 × 19 + 3 × 3) / 30.60`. Only fees on kept items enter this average.

## What would change the decision?

Only the store can authorize a refund, and it must do so strictly before the item cutoff. A store that approves the tee return on day 10 after a day-7 payout must fund it outside the contract. There is no creator clawback. A lost store key or a refusal to approve a return leaves the buyer without an on-chain refund.

Before considering a pilot, replay an existing marketplace’s anonymized history, freeze the policy and evaluate later orders. Measure gross exposure, fee-weighted days saved, late refund value and time between eligibility and settlement. Reject the policy if the savings do not justify the late refunds or the operator cannot fund them. The [historical holdout](holdout.md) illustrates the risk using inferred cancellations. No merchant has piloted the product.
