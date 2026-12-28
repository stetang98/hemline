# Field notes: returns, holds, and creator clawbacks

Review for judges of a real affiliate cash problem, and of whether a per-line store escrow could address it. Checked 2026-12-28. No adoption, volume, or retention figures are claimed. Hemline's test cart (72 XLM at 15% for 300 seconds, 48 XLM at 10% for 15 seconds) is a protocol fixture, not market evidence.

## Sources

Four public pages. Quotes below are limited to text retrieved from them.

1. Shopify Help Center, "Paying creators on Shopify Collabs": <https://help.shopify.com/en/manual/promoting-marketing/collabs/merchants/payments>
2. TikTok Shop Seller University, "Affiliate orders page FAQs" (`knowledge_id=2467877215749930`): <https://seller-us.tiktok.com/university/essay?knowledge_id=2467877215749930&lang=en>
3. impact.com Help Center, "Reversed Actions Explained for Partners": <https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/action-management/reversed-actions-explained-for-partners>
4. impact.com Help Center, "Batch Modifications & Reversals Reference": <https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/batch-modifications-and-reversals-reference>

Verification. Pages 3 and 4 were read from their `.md` mirrors, both HTTP 200. Page 2 returned HTTP 200 and a client-rendered shell; the essay sentences were not in the HTML, so the TikTok quotes are from the search index of that essay URL. Page 1's English help text was retrieved through search, including the same holding-period sentences in Shopify's translated help mirrors. A direct GET of page 1 from this machine returned HTTP 403 with the title "Verifying your connection...", so the HTML body was not re-read here.

## Evidence

Shopify Collabs puts future affiliate commission in a holding period before it is billed. The merchant page says the commission of canceled and fully refunded orders is automatically canceled during that period. The default hold is 30 days. The merchant can set 1 to 90 days. After the hold, the commission is added to the Shopify bill. Automatic commission payments carry a 2.9% processing fee. The worked example on the page is a $100 sale, a 10% commission, and a $0.29 fee. The same page says the merchant can open a payment dispute while commission is still in the holding period.

That auto-cancel rule is stated for orders that are canceled or fully refunded. The page does not state what a partial refund does to commission. Treating a one-line return on a multi-line order as unpaid commission is a hypothesis, not a sentence in the help article.

TikTok's indexed affiliate-order FAQ gives an order-level formula: actual commission equals (revenue minus refunds) times the commission rate. A canceled or fully refunded order pays no commission. From 15 April 2025 (UTC+0), commission is typically paid on the 15th day after delivery. Payment waits for seller settlement, so a seller period of delivery plus 31 days pays the creator at 31 days. Commission is not paid while a dispute, refund, or return request is still open. The indexed FAQ describes estimated commission changing because of returns and partial refunds. It does not, in the text retrieved here, say whether a return opened after the commission is already withdrawable is clawed back.

impact.com's partner article says a brand may modify or reverse a pending action, which changes or cancels the payout. One listed reversal reason is "Item returned": the consumer returned the good and the brand refunded them. When the locking date in the contract arrives, no further changes are applied, and the action locks in the status it has. A reversal before lock cancels the payout the partner would have received.

impact.com's batch reference separates order-level reversal from item-level reversal. An order-level reversal sets the order amount to 0. An item-level reversal names a SKU. The reference's item-level example uses one order id on two lines: one line with amount 0, and another line modified to amount 15. The reason code `ITEM_RETURNED` means "Item was returned". So a documented affiliate ledger can zero one SKU and keep another SKU on the same order, while the action is still unlocked. The partner article still applies one locking date to the action. After that date the partner article allows no further change.

## Why a per-line store escrow could help

The published failure mode is a timing mismatch on mixed outcomes.

A whole-order hold has to stay open until every line on the order is past the point where a return or dispute can still change the payout. TikTok's indexed rule withholds commission until open return requests are resolved and until the seller settlement clock finishes. A kept item on that order waits with the disputed item. Shopify's automatic cancel, as written, fires when the order is canceled or fully refunded. A cart with one returned line and one kept line is outside that sentence.

impact.com already shows the accounting shape that matches the mixed cart: reverse one SKU, adjust the other, before lock. That adjustment is a brand file or UI action against a pending action. It does not escrow the item price, and it does not release the kept SKU on a shorter clock than the action's locking date.

A per-line store escrow, as this repo's wire contract specifies, holds each line's gross until that line's own unlock. Before unlock, the merchant refunds that line to the original buyer. After unlock, anyone can settle that line: the creator receives `floor(gross * bps / 10000)` and the seller receives the remainder. A kept line can settle on its own window while a sibling line is still inside its refund window. That is the concrete difference from a single order hold and from a single action locking date.

This is a mechanism argument. It is not evidence that merchants or creators want the mechanism, or that it reduces disputes.

## Tradeoffs

Escrow here locks the line gross, including the buyer's principal. Collabs, on the merchant page, holds commission status and later bills the merchant. The sale proceeds are not described as locked for a buyer refund. Funding the refund from the line is a real property of gross escrow. It also locks seller and creator cash for the whole window, which a commission accrual does not do.

After unlock the line transition is one-way. A return or chargeback that arrives later is outside the escrow. That residual matches impact.com's rule that the locking date ends modifications. A short window moves loss onto the merchant and creator who already settled. A long window recreates the creator wait the design is meant to shorten.

The unlock is a checkout parameter in seconds. TikTok's indexed clock starts at delivery and can stretch with seller settlement. A checkout window can expire before the buyer is allowed to return, or it can run long after the item is clearly kept. Delivery scans, carrier delays, and per-SKU return policies are outside the term `{creator, gross, bps, window}`.

The term is one creator, one rate, and one gross per line. Exchanges, partial quantity, shipping, tax, and a second creator on the same line are unspecified. impact.com's item-level file can change quantity and amount before lock. This contract refunds the whole line or settles it.

Permissionless settle after unlock depends on the clock and on someone submitting `refund` in time. A merchant who misses the cutoff has no on-chain clawback. Off-platform make-goods remain a manual process, which is the same class of cleanup impact.com points brands to once an action has locked. That cleanup is outside this testnet contract.

The 2.9% Collabs processing fee is a platform cost. This note does not claim the escrow is cheaper.

## Pilot, metrics, and falsification

No pilot has been run. The following is a pre-registered test, not a result.

Run a ledger of multi-line carts in which at least two lines have different windows, and apply a refund to exactly one line while `now < unlock` for that line. Use the protocol's own status codes: 0 held, 1 refunded, 2 paid.

Kept-line lag. Success: the kept line reaches paid at its own unlock, and that time is earlier than the longest window on the same cart whenever the windows differ. Falsify if the kept line waits until the longest window, or if settle succeeds before its unlock.

Returned-line leakage. Success: every line refunded before its unlock ends refunded, the creator amount on that line is 0, and the buyer receives that line's gross. Falsify if any such line ends paid, or if the refund debits a different line.

Post-window residual. This needs a return log with timestamps, which testnet clocks alone do not provide. Before looking at outcomes, set a bar: if returned or charged-back gross after unlock exceeds 5% of settled line gross, the window is too short and per-line escrow has not replaced clawback. The 5% bar is a decision rule for the pilot. It is not an industry base rate.

Creator retention and payout satisfaction are not measurable from this repository. Do not score them here. A later pilot with real creators would need two rates frozen before any payout rule changes: the share of creators who promote the same merchant again within 30 days of a first payout, and the share of payouts that are disputed. Falsify a claim that creators accept line-level escrow if either rate worsens against the hold policy they already have, on a sample size chosen in advance. No such sample exists in these notes.
