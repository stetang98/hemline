# Who would pay to check a partial return?

**Start with the affiliate manager at an agency serving shops with third-party returns warehouses.** They already reconcile orders before commission deadlines. Our hypothesis is that a shop might pay to reduce reconciliation work. Creators benefit from a check on blanket reversals. The next question is how often a separate warehouse record changes a decision that the shop’s existing software would make.

[Try a payout review with two files](https://stetang98.github.io/hemline/match.html) · [Verify what actually ran on Stellar](https://stetang98.github.io/hemline/mandate.html)

[Run the two-cycle comparison](https://stetang98.github.io/hemline/pilot.html) · [Independent warehouse checks](warehouse-checks.md) · [Policy and buyer evidence](pilot.md) · [Same retailer, two data sources](same-brand.md)

## What the evidence supports

| Test | Observation | Limit |
| --- | --- | --- |
| Can the same symptom be found twice? | A [March 29 Collabs review](https://apps.shopify.com/reviews/2140876) and a [November 19 thread](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041) describe full commission amounts persisting after most items came back. | Two public accounts. We have no access to their orders. The November author sought automatic adjustment and explicitly denied having evidence of ongoing abuse. |
| How visible was this issue in a fixed sample? | We screened 100 distinct public Shopify Collabs ratings in newest-first order. 39 had text, 7 included the English word commission or commissions, and 1 also mentioned partial refunds. | The March report above is that single hit. We count it once. Neither the keyword screen nor the support posts establish frequency in orders. |
| Do publishers care? | In [APMA’s Voice of the Nation 2025](https://theapma.co.uk/download/7627/#page=27), 51% selected declines or reversals among their challenges, behind tracking at 55%. The UK publisher survey had 173 completions. | Self-selected, multiple answers, all causes. The chart does not specify a question-level denominator. 51% is neither the fraction of commissions reversed nor a measure of demand for crypto. |
| Who does this work today? | [Rheinwunder](https://rheinwunder.com/en/services/affiliate-marketing/report/) describes checking retail orders and amending partial returns via Awin for a retailer. A [Refersion customer](https://apps.shopify.com/reviews/1119193) reported a one-year software commitment above $300/month and questioned its value. | An agency already performs this function. The subscription covered broader affiliate software. Neither is a Hemline customer or a price benchmark for escrow. |
| Can a second party see something different? | [RGIS](https://www.rgis.co.uk/wp-content/uploads/2025/12/Seasonal-Returns-Verification-EN.pdf) describes annual independent inspections for a food manufacturer. It counted 15.6% fewer units than retailers initially declared. | Vendor case study about unsold seasonal inventory. This shows a reason to count independently in another industry. It cannot estimate commission discrepancies, demand or savings here. |
| Would we recommend it to our first shop? | [14 distinct orders](merchant-check.md), all single-SKU. No nonzero affiliate commission or refund fields in the supplied statements. | No. That sample offers no reason to replace an existing process. It cannot estimate the market. |

[Other merchant reports](store-voices.md) · [Creator accounts and counterexamples](creator-voices.md) · [Prices and switching evidence](alternatives-cost.md) · [Warehouse data constraints](returns-fit.md)

### A concrete choice before payday

The merchant’s example supplied the count of six items and five returns. The amounts and days below are fictional. The reported merchant did not claim six returns. We introduced a sixth claim to test creator protection.

| Rule on the same six fees | To store | To creator | What was checked |
| --- | ---: | ---: | --- |
| Pay the original commission unchanged | 0 | 9 | Calculation only |
| Accept every timely store claim | 9 | 0 | [Store-only Testnet control](../evidence/store-all.json) |
| Require the creator’s chosen desk to agree | 7 | 2 | [Five signed Testnet calls](../evidence/mandate-order.json) |

The original bill and the blanket reversal are two different baselines. Their differences from the final split must never be added together as savings. Five claims plus five receipts also lead to 7 and 2. The second signer changes nothing in that case. **If the shop’s existing system already pays 2 on these lines, the shop gains zero in direct payout corrections.** [Awin](https://help.awin.com/developers/docs/shopify) already supports partial adjustments. Start there when all parties accept the same source.

## How to test a real batch without moving funds

1. Before reviewing results, pick one complete closed payout cycle for a single program and currency. Record the payment scheduled under the existing system and staff time. Exclude goodwill refunds without physical returns, exchanges, partial units and attribution disputes. Count exclusions separately. A warehouse cannot settle those cases.
2. Choose **Compare two CSVs** in the [local check](https://stetang98.github.io/hemline/match.html). Download the two templates. Replace identifiers with shared random aliases outside the tool. Map a single physical unit to each pair. The two source systems may have different IDs. Do not match by product name or price. Record unmappable rows and their fees separately.
3. Use the same set of mapped units in both exports. The shop supplies fee, deadline and day of the reversal request. The warehouse independently supplies receipt day. Day zero is funding. A blank event field means no record as of export. A missing row blocks comparison. A day equal to the cutoff is late. These are replay assumptions, not signed approvals.
4. Where line-level scheduled payouts are available, append `scheduled_usd` as the last store column. Use a number between zero and the original fee on every row. Check the changed line count and both directions separately. Try **Same total, different fees**. One $5 reduction and one $5 increase cancel in aggregate. Both decisions need review. Without the column only totals are comparable.
5. Compare the actual scheduled fees with the amount that would remain payable after timely matches. Review every exception with both sides, including late records. An unexplained difference is not a saving. Recompute after corrections. Include staff time at loaded cost, warehouse overhead, funding, exchange and network costs. [Estimate capital costs](https://stetang98.github.io/hemline/store.html#cost) separately. Never count a creator’s lost fee as a benefit unless the parties agree it was overpaid.
6. Download aggregate counts and cents only. No line IDs or source rows go into the download. Treat small aggregates as private. The production page blocks network connections and uses no wallet. Anyone testing privately can keep the result.

[![Two fictional orders with opposite five-dollar corrections lead to the same payout total.](offset.png)](https://stetang98.github.io/hemline/match.html)

### Proposed decision rule

Repeat on a later, untouched cycle. Require complete explanations for all decisions, no new incorrect reversals, and timely responses from the independent desk. If mismatches disappear once IDs are cleaned, use ordinary reconciliation. If merchant benefit after extra costs is nonpositive, stop. If both tests pass, ask whether the budget owner would actually pay for a second reconciled cycle. A signed pilot and a paid renewal would be different milestones. We have neither.

Only introduce Stellar where the parties require enforceable deadlines and a fixed recipient, the merchant accepts prefunding, and the creator can verify the operator. Different public keys do not demonstrate separate control. No contract can observe a parcel. The current demo binds fee positions and accounts, not the physical goods list.

## Audit the evidence

Checked December 28, 2026. The [APMA report](https://theapma.co.uk/download/7627/) lists its methodology near the front. The question is on printed page 25 and the chart on printed page 26, PDF page 27. The document reviewed had SHA-256 `b58490b3ceaf947077cb6e5e3bb4364eb48722686281bb7ebedcda192e45f212`.

For the Collabs screen, we took the first ten English-interface [newest-first results pages](https://apps.shopify.com/collabs/reviews?sort_by=newest) with no rating filter, ten ratings each, dated March 29–December 20, 2026. We matched the words "commission" or "commissions" and "partial refund", "partial refunds" or "partially refunded" using the [published English regular expressions](../research/reviews.py). We manually checked the overlap and independently parsed the 100 records in a browser. A translation or different wording can be missed. Empty ratings, merchant selection effects, changing pages and retrospective edits limit interpretation.

Run `python3 -B research/reviews.py` to recount [public review IDs, dates and flags](../evidence/reviews.json). These are public app review references, unrelated to the private order sample. No review text, merchant identities or HTML are bundled. To rerun the screen on saved pages, place the English HTML in a separate directory as `1.html` through `10.html`, then run `python3 -B research/reviews.py --pages DIRECTORY`. Newer pages will move. Recounting the snapshot checks its arithmetic only.
