# Payments landscape

This note compares Hemline with products a merchant can buy, and with three earlier Stellar hackathon projects in payments or commerce. It is not about [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules) (rules updated 9 December 2026). Submissions there run 14–29 December 2026, judges clone and run the repo, a demo video is optional, and there are no winners. Reviewed 28 December 2026.

## Earlier winners

No page below publishes a prize transaction.

**PayZoll**, [Build Better](https://dorahacks.io/hackathon/build-on-stellar/detail) (deadline 31 March 2025). The [DoraHacks recap](https://dorahacks.io/blog/events/stellar-25-recap/) names PayZoll_Stellar first and says first place was 12,000 USDC, matching the prize card. The same paragraph first calls that winner only “a project enhancing financial accessibility.” Live demo sessions were offered. No scoring rubric is published. The [project page](https://dorahacks.io/buidl/25141) is payroll: the employer pays, a preferred-token swap can run, and the worker receives that token. The team disclosed earlier EVM versions.

**Honorarios**, Stellar Odyssey, 19–26 September 2026. The [SDF ambassador report](https://stellar.org/blog/ecosystem/stellar-ambassador-program-september-october-2026) says it finished first among six teams sharing a $1,000 pool. Its own cash amount is not itemized. Each payment from abroad splits 92% to the freelancer and 8% to a tax reserve only they can move. The event ended with live pitches in Lima and a virtual track.

**Streamr**, [Scaffold Stellar](https://dorahacks.io/hackathon/scaffoldstellar/detail) (deadline 10 November 2025). Rules required a demo video, a deployed contract, a front end, and Stellar Wallet Kit. The ladder is $5,000, $2,000, $1,250, $1,000 and $750 in XLM. The [winners page](https://dorahacks.io/hackathon/scaffoldstellar/winner) names Streamr for programmable payment streams and subscriptions. An [AIGC recap](https://dorahacks.io/hackathon/scaffoldstellar/report) ranks it third. That rank is generated text, so $1,250 is not treated as paid.

## What a buyer can use today

| | What is held | When the other party is paid | If one item comes back | Who can move funds |
| --- | --- | --- | --- | --- |
| [Trustless Work](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-lifecycle/release-phase) | Stellar assets in a Soroban escrow. Mainnet fee 0.3%, plus a platform fee. | An approver flags the milestone. Only the release signer pays. | A dispute resolver can reallocate or cancel. The [types page](https://docs.trustlesswork.com/trustless-work/introduction/technology-overview/escrow-types) says per-milestone payouts are “coming”; the release page says one approved milestone can pay alone. | Named wallets. |
| [Shopify Collabs](https://help.shopify.com/en/manual/promoting-marketing/collabs/merchants/payments) | The commission, on the Shopify bill. Not the sale. | After a hold of 1–90 days (default 30), then PayPal or bank. Fee 2.9% of the commission. | A cancel or full refund drops that commission during the hold. The merchant can dispute and pay some orders. Partial refunds are not specified. | Shopify, after the bill is paid. |
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | The organization’s distribution account. | An operator marks the disbursement ready. Payment starts after that receiver registers a wallet. | No shopper return window is documented. | The organization’s users and its submitter. |
| Hemline, this repository | The whole line, from one native test-XLM payment. No protocol fee in this prototype. | At or after that line’s ledger cutoff: creator `floor(gross × bps / 10,000)`, merchant the remainder. | Before the cutoff, only the merchant can refund that line in full. That creator is not paid. | Anyone may settle after the cutoff. Only the merchant refunds. |

## Overlap, then the difference

Trustless Work already escrows Stellar assets and pays a named receiver in stages. Collabs already waits through a return window before a creator is paid, and drops commission on a full refund. The Disbursement Platform already pays many Stellar accounts from one instruction.

None of those pages states Hemline’s rule: a ledger deadline on each line, a merchant-only refund of that gross before it, and a fixed split any caller can release at the deadline. A failed recipient transfer rolls that split back. Trustless Work instead requires an approval flag and one release signer. Collabs holds only the commission. The Disbursement Platform never escrows the shopper’s checkout.

These pages do not prove that no other Stellar contract uses a deadline. No Stellar affiliate product with a published hold rule appeared in the docs read.

## What to show a buyer

Honorarios won a live pitch with one split, two destinations, and one person allowed to move the reserve. Put both amounts and both permissions on one receipt.

Scaffold required a video of a deployed app. A payment stream is a different clock from a return deadline. Record one line closing while the other stays refundable.

PayZoll names the asset at each step and says the Stellar build followed earlier EVM versions. Name the asset, and say what is new.

## Limits

No receipt confirms PayZoll’s 12,000 USDC or Streamr’s place. Honorarios’ share of the $1,000 pool is unpublished. Trustless Work’s pages disagree on multi-release payouts. Hemline is a Testnet prototype: full-line refunds only, no dispute process, and no pilot.
