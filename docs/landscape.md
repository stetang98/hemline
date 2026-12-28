# When can someone move the money?

The interesting moment in [this Testnet receipt](https://stetang98.github.io/hemline/?order=4117711649475388097&step=1) is ledger 6481913. A visitor just released 48 test XLM to two fixed destinations. The store can still refund the buyer the other 72 XLM. Neither party needed a Hemline server to decide which operation was allowed.

## Alternatives a merchant could consider

| Product | What it already does | What to compare in Hemline |
| --- | --- | --- |
| [Shopify Collabs](https://help.shopify.com/en/manual/promoting-marketing/collabs/merchants/payments) | Holds creator commissions and cancels them on cancellation or full refund during the hold. | The [fee reserve](https://stetang98.github.io/hemline/desk.html?case=six) lets a merchant cancel one line while an independent caller releases another. Buyer refunds stay with the store. |
| [Stripe Connect](https://docs.stripe.com/connect/marketplace/tasks/accept-payment/separate-charges-and-transfers) | A marketplace can split one charge across several connected accounts. | A funded Hemline quote gives a creator a public ledger deadline and a release they can trigger themselves. An existing payment processor can still handle the sale. |
| [impact.com](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/batch-modifications-and-reversals-reference) | Supports changes and reversals at SKU level. | The funded item has its own ledger deadline. Once it expires, even a visitor can trigger the predetermined payout. |
| [Trustless Work](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-lifecycle/release-phase) | Supports programmable Stellar escrow with milestone approval and a release signer. | Here the release condition is ledger time. No separate release signature from the merchant or approval flag is required. Hemline lacks a dispute resolver. |
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | Helps organizations distribute payments to multiple recipients. | Hemline handles the earlier decision of which item is still refundable and which proceeds can be distributed. |

These comparisons cover the linked public workflows reviewed on December 28, 2026. They cannot establish exclusivity. A store whose products all share the same deadline may prefer its existing commission system.

## A precedent on Stellar

The [Stellar Development Foundation’s account of Stellar Odyssey](https://stellar.org/blog/ecosystem/stellar-ambassador-program-september-october-2026) describes Honorarios, a winning project that reserved 8% of an incoming freelancer payment for tax and paid out 92%. A split alone is familiar. Hemline’s question is how to keep one part of a buyer’s payment reversible while another part has already split irrevocably.

To test the tradeoff with a merchant, [compare two policies](https://stetang98.github.io/hemline/store.html) on the same rows. Inspect the amount of additional late refunds alongside earlier creator fees. The [proposed pilot](field-notes.md) also measures actual settlement delays and reconciliation errors. No customer pilot has run.
