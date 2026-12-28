# A creator can check the goods before signing

[Try the receipt](https://stetang98.github.io/hemline/creator.html) · [Watch the four sessions](https://stetang98.github.io/hemline/creator.mp4) · [Compare payout costs](https://stetang98.github.io/hemline/pilot.html#advance)

A creator has one practical question after a disputed return. Can the shop take back the cap fee by switching it with the tote? In this example the two items have different fees and deadlines. Swapping just the product codes keeps every amount intact. It changes what the signers agreed to pay for.

## Follow one deposit

[Order 15449417475974075903](../evidence/bound-order.json) uses fictional items and real Stellar Testnet calls. The builder controlled all accounts. Amounts below are test USDC. Only the commissions enter the contract. The merchant retains responsibility for customer refunds.

| Ledger and transaction | Change | Shop recovered | Paid to creator | Held |
| --- | --- | ---: | ---: | ---: |
| [6487890](https://stellar.expert/explorer/testnet/tx/1f1f2bdcb4f60c2b6bae899df1aad512071ba90d1fb20bd4b1b0928d7a0c74c1) | Creator signs item digest and terms | 0 | 0 | 0 |
| [6487891](https://stellar.expert/explorer/testnet/tx/d941c55994c2e3640c93321accd2d19ec9ab7b3bf717f7e4af5e4ff2cf5e47fe) | Store reserves all six fees | 0 | 0 | 9 |
| [6487892](https://stellar.expert/explorer/testnet/tx/846f9afac4c10779a05ad03ed8312b8732b25df9f67e7de7deeddbdd8708c183) | Store requests all six back | 0 | 0 | 9 |
| [6487893](https://stellar.expert/explorer/testnet/tx/914815166f664297596ac0172f9da47ed7515185d1b6e58fca8a62865da08e48) | Desk confirms the first five | 7 | 0 | 2 |
| [6487902](https://stellar.expert/explorer/testnet/tx/16f65efc8b63e892f47f17fc805b8fc32807a672e3e9658c1d00b3024114b242) | Visitor releases the cap fee after its 45-second window | 7 | 2 | 0 |

The calls cost 0.5289243 test XLM in total. This excludes deployment, account setup and exchange. There is no mainnet cost estimate. [Deployment record](../evidence/bound-deployment.json) · [Contract](../bound/src/lib.rs) · [Testnet explorer](https://stellar.expert/explorer/testnet/contract/CCM47ZOG3QBX4SHOJLDOK5FVBIHDDLIDUXDE7AFSGTVQ5SIUXCT2MWIA).

## Check what the signatures cover

The [canonical file](../evidence/manifest.json) is a UTF-8 JSON array with no added whitespace or trailing newline. The [encoder](../src/bound/manifest.ts) serializes the schema name, network, deployed contract, token, order number as text, and six ordered rows. Each row holds its unit reference, SKU, quantity of one, fee in ten-millionths as text and window in seconds. The first five windows are 300 seconds. The last is 45. The ledger clock starts at funding.

The creator commits to the SHA-256 digest when nominating the warehouse. Funding and both approval calls must repeat the same digest. The contract compares bytes. Each browser must also check the human-readable contents before its operator approves. A visitor can only trigger a payout to the stored recipient. At the exact cutoff, reversal closes and release opens.

```sh
npm ci
npm run verify:bound -- --offline
npm run verify:bound
```

The [verifier](../src/bound/check.ts) checks the canonical file and [signed archive](../evidence/history/bound.json). Online it also checks the deployed 9,922-byte Wasm, token, public terms and balances represented by the pool, transactions and transfer events. The read-only simulations change the item digest at funding and warehouse approval (#19), replace the warehouse (#17), or leave the already-funded terms intact (#4). These are simulations, so there are no transaction IDs for the rejected changes. Live checks need retained Testnet data. Saved files cannot prove inclusion, exact ledger time, execution or current balances.

## Try four roles

1. Open the [store](https://stetang98.github.io/hemline/sign.html?role=store) and [warehouse](https://stetang98.github.io/hemline/sign.html?role=desk) in separate sessions. Create temporary Testnet accounts. Keep each tab open. Reloading discards its key.
2. In a [creator session](https://stetang98.github.io/hemline/sign.html?role=creator), confirm both addresses with their owners, check the six units and sign. Pass the order number and creator address to the store.
3. At the store, check the creator, desk and items. Try the item swap before funding. Reserve the fees and request all six back. In the warehouse session, load the order and confirm only five in time.
4. Open the order link in a fourth session. After the cap cutoff, submit release and refresh the other sessions. The [filmed order](https://stetang98.github.io/hemline/sign.html?id=12499202498278541661) used this path. The film shortens waiting time. To run the [browser test](../e2e/mandate.spec.ts) with disposable Testnet accounts use `npm run build && LIVE_BOUND=1 npm run e2e -- mandate.spec.ts`.

A digest cannot prove that the initial mapping was honest, that a parcel arrived or that two accounts belong to different operators. A late desk can cause an incorrect payment. The demo uses a fixed six-item list. Real deployment would need authenticated source records, a private mapping with a fresh random salt per order, verified identities and a remedy for late or disputed goods. Never publish real shipment data in these examples.

## What would make this worth buying?

The buyer hypothesis is a partnerships lead willing to reserve commissions for a creator who requires a funded payment date. The [merchant report](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041) describes five returns. The sixth request is our stress test. [Awin](https://help.awin.com/docs/validating-commission-payments) already allows corrections. If shop adjustments resolve every case and the creator trusts payment, stop there.

**Why timing matters.** At an [APMA discussion](https://theapma.co.uk/apma-webinar-summary-fixing-affiliate-payments-to-unlock-growth/), Genie Shopping’s CEO described a backlog and using Revving from 2023 to bring payments forward. This is one publisher’s account. It establishes neither a price for Hemline nor a need for warehouse approval. [Our catalog count](pilot.md#payment-terms-in-the-open) also separates advertised payment terms from observed approval times.

**A price to compare.** [impact.com Lightning Pay](https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/finance/payments-withdrawals-and-balance/instant-withdrawals/access-your-earnings-sooner) lists fees from 1.50% to 9.50% for eligible advances. The [calculator](../src/advance.ts) uses the ten listed tiers as of 28 December 2026. It excludes day seven because the eligibility text and first band overlap. Eligibility varies. Hemline makes no advance and cannot accelerate a fee while the review window remains open.

Only compare earnings that could actually reach the publisher by the same date. For each closed cycle subtract all added costs, including merchant financing, inspection, conversion and settlement, from the documented advance charge that would be avoided. Use zero for an unpaid fee. The listed charge never enters this calculation. Do not add this result to a merchant’s separate enforcement budget.

| Fictional $100 commission, 35 days early | Listed charge | Assumed avoidable fee | Added costs | Difference |
| --- | ---: | ---: | ---: | ---: |
| First cycle | $3 | $3 | $2 | +$1 |
| Second cycle | $3 | $3 | $4 | −$1 |

There is no repeat cost advantage here. Even two positive cycles would still require agreement on who pays. Our [14-order check](merchant-check.md) found zero qualifying orders. We have no matched external payout history, independent warehouse pilot, paying customer or commitment to prefund. The [two-cycle test](pilot.md) specifies what would change this assessment.
