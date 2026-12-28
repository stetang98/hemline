# Hemline · One Stellar payment, independent payouts

**Why should a tote return hold up the cap creator’s pay?** A store signs prices, beneficiaries and refund windows on Stellar. A buyer pays once in test USDC or XLM. Anyone can trigger the cap payout when its deadline passes, even while the store can still refund the tote.

[**Open the signed USDC order**](https://stetang98.github.io/hemline/desk.html) · [**Watch 44 seconds**](https://stetang98.github.io/hemline/signed.mp4) · [**Review the Rust contract**](offers/src/lib.rs) · [**Compare return policies**](https://stetang98.github.io/hemline/store.html#holdout)

[![A visitor has released 4.80 USDC while 7.20 remains refundable](docs/desk.png)](https://stetang98.github.io/hemline/desk.html)

We built this for **creator marketplaces that already hold the full buyer payment** and settle one store per basket. A database can calculate a commission. Here, an independent fee payer can execute a funded obligation without a marketplace server or another signature from the store. The signer cannot redirect the payout. If a store just needs affiliate accounting, a fee reserve locks much less cash. [See the comparison](docs/merchant-decision.md).

## How to run

Open [Signed orders](https://stetang98.github.io/hemline/desk.html) or run this from a fresh clone with Node 24 and npm.

```sh
npm ci && npm run dev -- --open /desk.html
```

No backend, environment variables, wallet or Rust installation required. Use HTTPS or localhost. All transactions are on **Stellar Testnet** with valueless test assets. Product names, referral assignments and policies are illustrative. No pilot, production store integration or real customer payments.

### Verify the film without signing

The [recording](docs/signed.mp4) follows [order 17852928338120672681](evidence/usdc-order.json) across three isolated browser sessions. Captions describe each role. Waiting time has been shortened. The page opens on the third step, with **270 seconds left** to refund the tote.

| Testnet call | Ledger | What the caller did | USDC held |
| --- | ---: | --- | ---: |
| [Store quotes](https://stellar.expert/explorer/testnet/tx/671c9e3c86a3c0f030010b41e9767fa9883a2e2b6f17aa38e001860b82044c50) | 6483211 | Signed 7.20 for five minutes and 4.80 for 15 seconds | 0.00 |
| [Buyer funds](https://stellar.expert/explorer/testnet/tx/e18886a768a28b6aa9d2eda89a54fb79f13a56e9900781ed0898295f915da709) | 6483218 | Paid once, starting both clocks | 12.00 |
| [Visitor settles](https://stellar.expert/explorer/testnet/tx/63c8969e1b7c417ebbee53fee113a7af9d2fd4714a5d6f4d972ed40fd8ccbcc8) | 6483224 | At +30s, released 4.32 to the store and 0.48 to the cap creator together | 7.20 |
| [Store refunds](https://stellar.expert/explorer/testnet/tx/14b1871668f06449c8640d187be669da2c9fe7ed04fcfedc7a61114d82265d26) | 6483227 | At +45s, returned 7.20 to the original buyer. The tote commission went to zero. | 0.00 |

Choose **Store refunds** to see the final allocation. **Verify on Stellar** checks the deployed Wasm and configured asset, then reconciles invocation sources, authorizations, the payment route, ordered token events and the final state with Testnet RPC. Export the four movements and the original quote as CSV. The check reads the latest state even when replaying an earlier step.

**Check saved transaction files** independently checks direct source signatures, terms and consistency of the saved XDR, results and events. This remains useful after RPC history expires. The files alone cannot establish inclusion, execution, exact close times or current state. Live verification reports unavailable history as unverified. [Verify both signed examples from Node](scripts/verify-offers.ts) with `npm run verify:offers` or run `npm run verify:offers -- --offline` for a local check.

### Run a fresh transaction

1. **Store.** Select **Create signed quote** and **Sign quote on Testnet**. Keep this tab open. Each demo key lives only in the tab’s memory. A reload loses the demo store’s refund key.
2. **Buyer.** Copy the public link into a private window. Review the terms and full recipient addresses. Choose **Pay with demo buyer** and confirm. The first buyer to fund the public quote gets the receipt.
3. **Visitor.** Open that link in a third session. Once the cap clock expires choose **Release** and confirm. Anyone can pay the network fee. The contract fixes both recipients. No refund button is available to a visitor.
4. **Store.** Refresh the order using the **Refresh** button in the original tab. Refund the tote before its five minutes expire. Inspect the four calls. The same tab can also play all roles using separate keys.

Friendbot provisions temporary accounts. For test USDC the demo creates trustlines and uses a strict-receive path payment from the temporary buyer, capped at 10 test XLM per test USDC and 100 test USDC per order. Liquidity and network availability vary. Choose XLM if the exchange route is unavailable. Funding and network fees are separate from checkout proceeds.

**Optional wallet.** The [Varial adapter](src/offers/accounts.ts) requests a Testnet account and checks the network, signer and transaction. Wallet buyers need their own test balance. USDC recipients need trustlines. This path has been tested with a simulated extension only. The live recordings use disposable accounts. Never enter a seed phrase.

## What Stellar enforces

The [signed contract](offers/src/lib.rs) uses a [muxed contract address](https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos) beginning with **W**. This binds the destination contract to a nonzero 64-bit order ID. Both are checked before pulling funds. The Stellar Asset Contract carries the same ID in the transfer event, so an indexer can reconcile a payment without guessing from amounts or memos.

| Call | Authorization and effect |
| --- | --- |
| `quote` | The store reserves a fresh ID and commits to 1–16 items with fixed recipients, amounts, commission rates and windows. Valid for 60 seconds to one day. The UI uses one hour. |
| `fund` | An authorized buyer accepts the unexpired offer once. One transfer starts all item clocks at the payment ledger. |
| `refund` | Before a line’s cutoff only the store may send its full amount back to the buyer. |
| `settle` | At or after cutoff anyone can execute the fixed split. The creator receives the floor of gross times basis points divided by 10,000. The store receives the remainder. Both transfers and state changes commit together or roll back. |
| `get_quote` and `get` | Anyone may read. A submitted call can extend storage within the network cap. A simulation alone does not renew it. |

Both assets have seven decimals. The signed contract allows 1–10,000 basis points, one second to 90 days per line and up to one million test units total. Its UI displays two items. The storage target is 120 days at three seconds per ledger, subject to the network cap. Long windows can require renewal or restoration. **Never pay a W or C address directly.** Only `fund` associates money with an order. Hemline cannot recover a direct transfer.

| Testnet asset | Contract | Evidence |
| --- | --- | --- |
| [USDC](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) | [CDPH7ZFAWPT77HRQ3SFD6BRV7T7HXDXH36LCTVC73ZH3OTHAFYQIWDUB](https://stellar.expert/explorer/testnet/contract/CDPH7ZFAWPT77HRQ3SFD6BRV7T7HXDXH36LCTVC73ZH3OTHAFYQIWDUB) | [Replay](https://stetang98.github.io/hemline/desk.html) · [XDR](evidence/history/signed-usdc.json) |
| XLM | [CBMC6TEKIBXAOGZKVLUVGKABRVB2QLCFDNXCIU3L344K2DQL3AMNVDJR](https://stellar.expert/explorer/testnet/contract/CBMC6TEKIBXAOGZKVLUVGKABRVB2QLCFDNXCIU3L344K2DQL3AMNVDJR) | [Replay](https://stetang98.github.io/hemline/desk.html?asset=XLM) · [XDR](evidence/history/signed-xlm.json) |

[Both deployments](evidence/offers.json) use the same 10,135-byte Wasm. SHA-256 is `4f7b082f065aa31d029d5a80d7d1ffc14f24d81d059e849e1cda8c35cf4b92db`. See the [client](src/offers/client.ts), [role flows](src/offers/flow.ts), [independent replay](src/offers/trail-replay.ts) and [deployed code reader](src/attest.ts).

## Where item deadlines help

[**Compare return policies**](https://stetang98.github.io/hemline/store.html) · [Platform policies and pilot design](docs/field-notes.md) · [Existing alternatives](docs/landscape.md) · [Reproducible study](docs/retail-study.md)

A single long hold delays every creator. Shortening every hold can strand a buyer’s refund. **For stores** compares the longest window in each basket with separate item deadlines on the same order history.

- In the fictional USD sample, a day-10 refund for a $40 shirt arrives too late for a seven-day window. Selecting **Set minimum to 11 days** covers it. Commission on kept items becomes eligible 3.3 days earlier on average, weighted by commission amount. These are simulated eligibility dates. They do not measure actual earnings or executed payouts.
- Import an anonymized CSV in [the six-column format](src/orders.csv). Use opaque IDs, USD prices, commission in basis points and whole days since payment. A blank refund day means no recorded refund. A refund on the deadline is already late. The planner reads at most 10,000 lines and 2 MB in browser memory. The production page blocks network connections and exports a per-item report locally.
- In the public UCI Online Retail records from one UK retailer in 2010–11, 620 of 14,549 eligible multi-product invoices had matching cancellation entries for some products within 30 days. Among two-product invoices, 10 of 610 had one match. These are inferred accounting links. They cannot establish physical returns, current prevalence or adoption. [Method and limitations](docs/retail-study.md) · [Python script](research/retail.py) · [Aggregate results](evidence/retail.json)

- In a separate [time-based holdout](docs/holdout.md), a rule fixed before September 2011 assigned different terms within 3,720 later baskets. Of 40,546 shorter-term lines, 40,384 had no matching cancellation in 30 days. Moving eligibility forward by 23, 16 or 9 days newly misses 59, 47 or 14 of the 162 inferred matches respectively. [Change the deadline](https://stetang98.github.io/hemline/store.html#holdout) to see the tradeoff. These historical accounting entries cannot predict merchant demand.

## Quick checkout · native XLM

[Quick checkout](https://stetang98.github.io/hemline/) is a smaller [contract](contract/src/lib.rs) in which the buyer supplies the terms at funding. Its 1–86,400 second windows and two-browser flow make it useful for comparing the two possible event orders. Use **Signed orders** above when a store needs to authorize terms before payment.

1. Choose **Pay 120.00 XLM**. Friendbot provisions a disposable buyer. A setup transaction creates the merchant, creator and fee-payer accounts. The buyer funds both lines in one native XLM transfer.
2. **Refund** the Market Tote in the original tab within five minutes. Only the merchant can approve that refund.
3. Once the Studio Cap’s 15 seconds pass, select **Release**. The ledger decides eligibility. The client can wait for a closing ledger before signing.
4. Inspect the receipt, then choose **Check Stellar** to read the contract again. Try **Edit terms** on a new order to change prices, rates or time limits.

**Try the opposite order.** Copy the funded receipt link to a private window. Release the cap from there after its timer ends. The second browser gets a fresh Testnet account and cannot approve refunds or change recipients. In the original tab, choose **Check Stellar** and refund the tote. [A recorded two-browser run](https://stetang98.github.io/hemline/?order=4117711649475388097) shows the [cap split](https://stellar.expert/explorer/testnet/tx/27c52e0e4dd33be2c79f6ff0d2287024f6d96201d74d213fec46d9af7575edb7) before the [tote refund](https://stellar.expert/explorer/testnet/tx/af5903cb4ed5cc5d266b9c3663acc7dc94163e206526fccae3dfd43138186993).

Keep the original tab open to retain the merchant key. Reloading discards it. The browser stores up to 24 public receipts and no signing secrets. If Friendbot is unavailable, **Replay a Testnet payout** opens the recorded example immediately. Its label distinguishes saved data from live reads.

Reference order **4206040964359205599** used Protocol 30. [Deployment](evidence/deployment.json) · [Receipt](evidence/example.json) · [Event and invocation XDR](evidence/events.json)

| Testnet transaction | Ledger | Effect in test XLM | Escrow remaining |
| --- | ---: | --- | ---: |
| [Fund](https://stellar.expert/explorer/testnet/tx/aea013e49dc40ef5508f7bc6f287d3e4858b5e7afae7138f482b1ce52de25e74) | 6481804 | Buyer sends 120.00 | 120.00 |
| [Refund item 0](https://stellar.expert/explorer/testnet/tx/11d943a3453b606102a5c1e378fb87ee24b31d7e964448802bb278002ca62f61) | 6481805 | Buyer gets 72.00 back | 48.00 |
| [Settle item 1](https://stellar.expert/explorer/testnet/tx/125ebd9cedcb77b8e082dc1f75c828cbc6e007b5543d09a3875a643f66a63df2) | 6481809 | Store gets 43.20 and Remy gets 4.80 | 0.00 |

Network fees and setup balances are separate. The [video](docs/demo.mp4) follows a different [two-browser order](https://stetang98.github.io/hemline/?order=13806859094509159234) with waits shortened. Its [receipt](evidence/film.json) records a [payment](https://stellar.expert/explorer/testnet/tx/c99508aca776aa18b35cf65058da254558e8a1568ab1572319d0faddc7cd8fd6), [visitor settlement](https://stellar.expert/explorer/testnet/tx/978a67e26a98e131bd9555ca97e5c3169933b5979dbca7c23a479c25f6a8f451) and [merchant refund](https://stellar.expert/explorer/testnet/tx/235abcc4544b2fb8936f1237fd4afb99ffc89d5b447b2575dd1323d210ff6cec). The introductory [payout-first replay](evidence/cap-first.json) uses a third order. The recording has captions, shortened waits and a QR overlay linking to the same order on the public site.

- [Soroban contract](https://stellar.expert/explorer/testnet/contract/CAOX5EZWLRCY2QE2EEZJLKBSQFZ62KWR7N4HXC6PKTS4EEQI3DBAMH5E) · `CAOX5EZWLRCY2QE2EEZJLKBSQFZ62KWR7N4HXC6PKTS4EEQI3DBAMH5E`
- [Deploy transaction](https://stellar.expert/explorer/testnet/tx/08ed3977ec3a522ca1f8b88a78f70b226381782237ccee3baf8615c69f36e44b) · ledger 6481768
- SHA-256 of the deployed Wasm · `2570d0ec925357b2d3288d48f5ea4faa95d31c569248a7acde445f9e5991517e`

Run `npm run verify` after installing dependencies. The [independent reader](scripts/audit/live.ts) checks the network, Wasm bytes, native token, deployment, authorization, invocation arguments, ledger changes, timestamps and events. It compares the on-chain W route, native transfers and final order with the saved reference. It never signs.

If Testnet history expires, live verification exits with an error. `npm run verify -- --offline` checks the saved invocation and event data for consistency only. A snapshot alone cannot prove ledger inclusion. Public Testnet resets can also remove the contract.

## Build and test

| Command | Scope |
| --- | --- |
| `npm run build` | Type-check and package the static app in `dist/` |
| `npm test` | Integer accounting, SDK serialization, signing, retries, negative verification cases and browser compatibility |
| `npm run e2e` | Checkout and planner at four widths, saved replays, offline failures, lookup and CSV regression checks. Build first. |
| `LIVE_TESTNET=1 npm run e2e` | Also check deployed code, perform a two-browser checkout and verify native transfers with test funds |
| `LIVE_OFFERS=1 npm run e2e` | Include a three-browser test USDC checkout with trustlines, exchange, separate signers, live verification and a final reload |
| `npm run witness -- USDC` or `npm run witness -- XLM` | Execute a signed order using temporary Testnet accounts and save the receipt in `.tmp/` |
| `npm run rehearse` | Create another real Testnet order from Node. Does not replace reference evidence. |
| `npm run format:check` | Check application and test formatting |

The [signed contract suite](offers/src/test.rs) includes 18 cases and the [quick checkout suite](contract/src/test.rs) includes 15. Run both against native Rust and their release Wasm as shown below. Enable both live flags together for the full browser run.

The browser suite uses Chrome or Playwright Chromium. Install a browser with `npx playwright install chromium` if needed. The browser compatibility unit test reports a skip when no browser is present.

### Rebuild both contracts

Use Rust 1.96.1 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1.0 for the recorded build. The recorded build uses the Stellar CLI build step. The following runs the same tests against native Rust and the optimized Wasm.

```sh
rustup target add wasm32v1-none
cd offers
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline_offers.wasm" cargo test --locked --lib
cd ../contract
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline.wasm" cargo test --locked --lib
```

Optional from the repository root, `npm run deploy:testnet` deploys a fresh quick checkout instance after the Wasm build. It uses a disposable Friendbot-funded deployer and writes metadata under `.tmp/`. It leaves the public demo and its reference proof unchanged.

## Boundaries

- This is a Testnet prototype. The browser transfer verifier supports the demo’s single-invocation transaction shape and v4 metadata. The signed-order verifier supports direct source-account authorization. The contract has no product attribution, fulfillment or proof of delivery. Neither contract has received a production security audit.
- Only full-line refunds are supported. The merchant decides whether to honor a return. The clock starts at payment. There is no dispute process, late clawback, partial quantity adjustment or automatic scheduler.
- Holding gross proceeds costs the merchant liquidity. An expired item needs a caller to trigger payout. A missing recipient account must be restored or funded before retrying. Archived ledger entries may require restoration.
- The UI uses recent contract events when available. Long-lived links can lose transaction history while the current order remains readable. The countdown estimates ledger time using the browser clock.

Built by [Ste Tang](https://github.com/stetang98) · [@Stetang3438](https://x.com/Stetang3438). AI-assisted implementation, testing and research with Codex and Grok coordinated in Orca. [Original generated product art](docs/visual-assets.md). Source released under [MIT](LICENSE). Third-party libraries and fonts retain their licenses. The production build includes dependency notices and font license files.
