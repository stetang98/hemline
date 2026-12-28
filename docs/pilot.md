# Would a second signer change the check?

[Run the two-cycle test](https://stetang98.github.io/hemline/pilot.html) · [Review individual fees](https://stetang98.github.io/hemline/match.html) · [Try a mixed inspection on the signed order](https://stetang98.github.io/hemline/mandate.html)

**Buyer hypothesis.** A retailer’s head of partnerships funds a recurring payout review through its affiliate agency. Start with an existing physical returns desk and an agreement that pays for kept items. A creator has to trust that desk, and the retailer must accept setting aside commission early. The files run locally for free. No merchant has paid for the check or committed to funding the contract.

## Four things a buyer can verify

1. **The agreement decides whether a reversal is wrong.** [RIPT Apparel, detailed terms p. 3](https://ui.awin.com/advertiser-terms/131842#page=3) protects the commission on retained merchandise. [DELIFE EU](https://ui.awin.com/merchant-profile/11783) describes declining even partially returned orders. Reject the latter use case. [Compare other policies](partial-policies.md).
2. **One retailer describes both functions.** [Everlane](https://www.everlane.com/pages/affiliates) excludes returns from commissions. [Happy Returns](https://happyreturns.com/resource/everlane-case-study) reports physical checks there, including a two-to-three-day review of flagged returns. Neither source connects those outcomes to publisher payments. We have no relationship with either firm. [Evidence at the same retailer](same-brand.md) · [What warehouses actually check](warehouse-checks.md).
3. **An ordinary adjustment can be enough.** [Rheinwunder](https://rheinwunder.com/en/services/affiliate-marketing/report/) describes this work for a retailer. [Awin](https://help.awin.com/docs/validating-commission-payments) supports partial amendments. Its bulk API and [other options](validation-buyers.md) should be compared first. Our shop-only column is a simple benchmark. Each buyer supplies what its software actually scheduled.
4. **Who can change the payment after review?** [impact.com](https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/finance/payments-withdrawals-and-balance/partner-payments-explained-from-action-to-payout) describes an overdue status if funds are short on the clearing date. [Dub](https://dub.co/blog/stablecoin-payouts) already offers USDC transfers. Hemline instead tests a specific promise. After funding, the creator can check the reserve, veto a different desk in advance and trigger release to their fixed address at expiry. An ordinary local check can calculate identical payouts. Only use escrow if the parties value enforcement separately.

## Try to disprove it

Choose two separate, closed payout cycles for one program. Freeze the first schedule before anyone sees the warehouse comparison. Keep the second cycle untouched while choosing the rule. Record an agreed final payout from completed reviews or appeals independently of the rule being tested. Do not use the model’s answer as the reference. Keep counts and fees for exclusions and unresolved rows separately. If either side cannot map the units or settle the reference, stop.

[Download the template from Test a local file](https://stetang98.github.io/hemline/pilot.html). Export UTF-8 without quotes, up to 10,000 units and 2 MB total. Each unit appears once. Use distinct closed orders in each cycle.

| Column | Meaning |
| --- | --- |
| cycle | 1 for the initial cycle, 2 for the repeat |
| order, line | Shared random aliases. Up to 32 ASCII letters, digits, underscores and hyphens. No leading hyphen. No original identifiers. |
| fee_usd | Full eligible unit commission, $0.01 to $100,000.00 |
| window_days | Agreed 1–90 days from funding. Keep the real review window unchanged. |
| claim_day, receipt_day | Day of store request and independent confirmation from 0 to 365. Blank means no record in a complete export. At or after the cutoff is late. |
| scheduled_usd | Existing payment originally scheduled for the creator between zero and full fee |
| agreed_usd | Independently resolved entitlement after review. Full unit fee or zero. |

Exclude goodwill refunds without physical returns, partial units, unverified missing lines, canceled shipments and attribution disputes. The browser reports too little and too much separately. See [ShipHero preparation](shiphero.md) for a separate synthetic desk export. The buyer must still join it to the store export and supply the final decisions. Use the local report privately. It contains counts, money and assumptions, never line IDs.

### How much could the retailer afford?

For each cycle compare three payouts with the agreed outcome. A store-only rule cancels a fee on a timely claim. A joint rule needs both events before cutoff. A difference between rules only counts as a restored fee when the agreed outcome supports payment. The fee goes to the creator. No change in commission counts as a retailer saving.

- Local review budget = avoidable staff cost minus added warehouse cost. Use net minutes saved after new routine work. Round labor down to cents.
- Separate enforcement budget = documented additional collection or enforcement costs avoided beyond local matching, minus funding and all other extra costs. Set unverified benefits to zero. For each fee use days to the later matching event or the full deadline. Multiply total fee-days by simple annual rate divided by 365 and round funding up to cents. Include delays beyond release eligibility, support, per-cycle setup, exchange and network charges in other costs.
- Stop if the joint rule misses a final decision. Require both the schedule and shop benchmark to need correction in **each** cycle. The smaller surplus across cycles caps the break-even fee for each service separately. Never subsidize a negative enforcement result with the local budget. A positive test warrants a conversation with the budget owner. It cannot show willingness to pay.

**Five valid returns.** This preset follows the item counts in the [merchant’s report](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041), repeated across two fictional cycles. Schedule all six commissions and confirm five genuine returns per cycle. Scheduled excess totals $14. A simple shop-side correction resolves every line. The desk adds zero corrections. Start with the existing platform.

**Fictional disputed fee.** Select **One disputed fee** and then **Try fictional costs**. Costs start blank. A failed accuracy test suppresses all projected savings. In each cycle the store claims all six fees and the warehouse confirms five. One $2 claim is unsupported. Correcting both restores $4 to the creator. At an assumed $15 per hour, 30 and 24 minutes saved and a $3 desk cost, local headroom is $4.50 then $3.00. Each cycle has 42 fee-dollar-days (7 × 4 + 2 × 7). Funding at 10% costs $0.02 rounded up. With $1 of other chain costs and no evidenced enforcement savings, enforcement loses $1.02 per cycle. Keep the check local. Change the second cycle to a late warehouse confirmation to see the rule fail outright.

![Two simulated cycles, illustrating how a store-only decision differs from a joint one.](pilot.png)

### Read the two reports

Compare each cycle separately. Both aggregate exports include dollar amounts for errors the second signer fixes and new errors it introduces. A late receipt can restore one correct payment and create a different overpayment of the same size. Check both amounts even if the total is unchanged. The cost report also estimates the additional avoided expense required to break even. A gap represents a cost to justify, never expected revenue.

The [separate creator comparison](https://stetang98.github.io/hemline/pilot.html#advance) asks whether equivalent payout timing could reduce an actual advance charge. It uses no order rows. See [eligibility and the two-cycle calculation](creator-protection.md#what-would-make-this-worth-buying). Do not add the result to either retailer budget.

## How an inspection reaches the desk

The [Happy Returns guide](https://developer.happyreturns.com/guides/headless-returns/#return-audit-webhook) and [public schema](https://developer.happyreturns.com/openapi/webhook/return-audit-webhook.yaml) describe an overall failed audit containing one passed and one failed unit. Access is restricted to participating partners. An omitted item or a pending event cannot establish a final outcome.

In the [demo](https://stetang98.github.io/hemline/mandate.html), choose **Replay a mixed inspection**. Compare Mixed with Both failed. Both show the same overall event, yet the proposed store share changes from 1.00 to zero. Six fees replays five passes. The desk can also load that example in a fresh order before signing. [The mapper](../src/joint/inspection.ts) uses synthetic IDs, shuffled items and a subset of fields. It checks complete mapping and final status. No provider webhook is connected or authenticated. People must still confirm eligibility. The contract records votes, never photos or underlying goods.

### A separate four-session run

On December 28 we used [four isolated browser sessions](../e2e/mandate.spec.ts) to run [order 11064949400587697222](../evidence/inspection-order.json). All roles were operated by the builder. The desk selected the mixed simulated inspection before signing. The [desk transaction](https://stellar.expert/explorer/testnet/tx/de9eeb37be29934d18bd32e492b47a3838f4628dea93de356470e517449a622a) returned 7 of 9 test USDC and [a separate caller](https://stellar.expert/explorer/testnet/tx/77093ab0005b2788357dd6c2252d203361cb17878fe4eafd701f1691e359ffc3) sent the last 2 to the creator. Run `npm run verify:mandate -- --inspection` to check the five calls, three transfers, public state and code while Testnet records remain. Append `--offline` for [local records](../evidence/history/inspection.json) only. A matching vote does not establish how an operator reached it or that any goods changed hands.

## Payment terms in the open

On 28 December 2026 we counted all 148 distinct listing URLs across eight English [Admitad fashion catalog](https://www.admitad.com/store/online-stores/clothing-footwear-accessories/) pages. Of 126 numeric payment terms, the median was 73.5 days, 82 exceeded 60 days and 40 exceeded 90. The remaining 22 were blank marks. Regional variants and marketplaces count as separate offers. No volume weighting, no inference about merchants who would buy, and no claim that 73.5 days is recoverable.

For the 21 first-page profiles, one canonical URL differed and was excluded. The other 20 showed a distinct **average hold** field (median 48.5 days, range 32–97). [Admitad describes](https://academy.affiliate.admitad.com/en/publishers/indicators) approval timing separately from payment. Neither field identifies the agreed return window. Do not subtract these medians. If a program needs more than 90 days to confirm returns, this contract cannot serve it.

In [2022](https://www.admitad.com/en-ae/blog/instant-payout-withdraw-your-earned-funds-faster/) Admitad reported that 80% of users of its acceleration tool enabled automatic switching at a 5% deduction. Eligible earnings were already awaiting payment. [The 2025 relaunch](https://www.admitad.com/blog/instant-payout-lite-returns-to-admitad/) also concerns funds awaiting advertiser payment. This is evidence of a different service, with different economics and payer.

Recount the [stored observations](../evidence/terms.json) with `python3 -B research/terms.py`. To reproduce extraction, save the English catalog’s first page as `folder/catalog/1.html` and append `page/2/` through `page/8/` for the others. Save the 21 first-page profile URLs under `folder/profiles/<offer-slug>.html` using the original slug even after a redirect. Run `python3 -B research/terms.py --pages folder --as-of YYYY-MM-DD`. The live catalog changes. The script assumes the eight-page structure observed on the sampling date and checks for duplicate URLs.
