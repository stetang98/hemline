# Who waits when a shopper returns one item?

**These are the initial notes on the full-payment option.** Our [current pilot proposal](market.md) starts with an affiliate manager checking two independent sets of records before any reserve is funded. The original full-payment scenario considered a marketplace holding buyer payments for one store per basket. Think of a maker selling made-to-order and returnable goods together. The store knows who referred each item. If its only concern is affiliate accounting, a [fee-only reserve](merchant-decision.md) ties up much less cash. What it needs to show each creator is which sale became final, when, and for how much.

## What one merchant reported

On November 19, 2026, [a merchant on the Shopify community forum](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041) described a six-item order with five returns and a commission still based on all six items. The merchant wanted returns reflected automatically. This is one self-report. We have no relationship with the author and cannot independently establish platform behavior.

We used **only the count of items and returns**. In the [reproduction on Stellar Testnet](https://stetang98.github.io/hemline/desk.html?case=six) a store funds six commissions for one creator. Each fee can be voided independently before its cutoff. A visitor triggers the surviving payout. Our prices, identities, rate and windows are fictional. We can demonstrate the settlement step. The store can match a CSV of approved returns by private line reference in the original tab. Automatic detection and sync with a shop would require an integration. The store still decides what qualifies.

## What established programs document

| Observation | Implication for a checkout |
| --- | --- |
| [Shopify Collabs](https://help.shopify.com/en/manual/promoting-marketing/collabs/merchants/payments) holds commissions for 30 days by default. Stores can set 1–90 days. Cancellations and full refunds during the hold cancel the commission. | A wait before paying a creator is familiar. The page does not specify how every partial return is allocated. |
| [TikTok Shop’s US affiliate FAQ](https://seller-us.tiktok.com/university/essay?knowledge_id=2467877215749930&lang=en) calculates commission on revenue after refunds. Pending returns and disputes can delay payment. | A displayed commission can change. A checkout should distinguish a conditional estimate from money already paid. |
| [impact.com’s batch reference](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/batch-modifications-and-reversals-reference) documents SKU-level reversals. Its [partner guide](https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/action-management/reversed-actions-explained-for-partners) describes the action locking date. | A merchant can already correct individual items. The experiment here gives each funded item an independently enforceable deadline and payout. |

Reviewed December 28, 2026. These pages describe specific programs. They establish that holds, adjustments and reversals exist. They do not establish universal platform behavior, demand for Stellar or any relationship with Hemline.

## What the experiment changes

Take a cart with two creators. At 15 seconds the cap can release 43.2 test XLM to the store and 4.8 to its creator. The tote remains refundable for 300 seconds. A single 300-second lock would make the cap wait another 285 seconds for eligibility. This is a comparison of **eligibility** under two example policies. Execution also requires someone to send a transaction. The numbers are accelerated demo settings.

The store gives up access to the entire line price during that window. That funds a possible refund but locks more working capital than a commission-only hold. A merchant must accept the return on time. A later chargeback is outside the contract. Real deployments would need delivery data, enforceable store policies, stable pricing, dispute handling and an independent review.

## Pilot that could disprove the idea

No customer pilot or live merchant integration has run. Start with a consenting merchant’s anonymized order export and replay it off-chain before moving any funds.

1. Compare actual payout times with the earliest eligible payout under per-item deadlines. Segment by cart size, creator and return policy. If all items have the same policy, there may be no timing benefit.
2. Count returns received after the proposed deadline. Compare the value exposed by early payouts with the seller’s cost of holding the full gross. Reject schedules that leave the store worse off.
3. Give creators a receipt and ask them to identify which items paid, which were refunded and what is still owed. Measure task accuracy, wrong-payee incidents and payout disputes. A shorter wait with less accurate reconciliation fails the pilot.
