# Hemline · Programmable escrow on Stellar

**One native XLM payment can fund several items. Each has its own refund deadline and fixed payout.** Before a deadline only the store can refund the buyer. At or after it anyone can call the Soroban contract to settle that item, and the caller cannot change who gets paid.

[**Replay the payout**](https://stetang98.github.io/hemline/?order=4117711649475388097&step=1) · [**Watch the 44-second demo**](https://stetang98.github.io/hemline/demo.mp4) · [**Verify deployed code**](https://stetang98.github.io/hemline/#contract) · [**Read the Rust**](contract/src/lib.rs)

[![Hemline. Return the tote. Pay the cap’s creator.](docs/cover.png)](https://stetang98.github.io/hemline/)

A small creator storefront sells a 72 XLM tote and a 48 XLM cap. The cap’s creator should get paid when the cap’s window closes, even if the tote is still refundable. A database can calculate the split. The contract holds the actual proceeds and lets an unrelated fee payer execute it without a second store signature.

## See the contract in action

1. Open [ledger 6481913](https://stetang98.github.io/hemline/?order=4117711649475388097&step=1). A visitor released the cap. Remy received **4.80** test XLM, the store received **43.20**, and the other **72.00** stayed in escrow. The tote had 270 seconds left on its clock.
2. Select **Refunded +35s**. The store returned the 72 to the buyer five seconds after the cap payout. The cap proceeds did not move.
3. Select **Inspect receipt → Verify transfers**. The browser checks all four native transfers across three transactions against Stellar Testnet. Export a CSV with recipient addresses, amounts in stroops and transaction hashes.
4. Select [**Verify contract → Verify deployed code**](https://stetang98.github.io/hemline/#contract). The browser reads the current contract instance and Wasm bytes from the same ledger, checks the native XLM configuration and compares SHA-256 with the [deployment record](evidence/deployment.json). Rebuild below to compare the source independently.

Replays start from saved events and never sign. Live checks rely on public Stellar RPC. Transaction history may expire before the contract itself. The code check works independently of past transactions. All funds are **Stellar Testnet** XLM. Products, people and policy settings are illustrative. No customer pilot or commercial integration has run.

## How to run

Open the [live demo](https://stetang98.github.io/hemline/) or run this command at the root of a fresh clone with Node 24 and npm.

```sh
npm ci && npm run dev
```

Open the local URL printed by Vite. No environment variables, wallet, keys, Rust toolchain or backend are needed to use the checkout. Use a modern browser on HTTPS or localhost. The browser talks directly to Stellar Testnet RPC and Friendbot. **Use test funds only.**

### Try it in a minute

1. Choose **Pay 120.00 XLM**. Friendbot provisions a disposable buyer. A setup transaction creates the merchant, creator and fee-payer accounts. The buyer funds both lines in one native XLM transfer.
2. **Refund** the Market Tote in the original tab within five minutes. Only the merchant can approve that refund.
3. Once the Studio Cap’s 15 seconds pass, select **Release**. The ledger decides eligibility. The client can wait for a closing ledger before signing.
4. Inspect the receipt, then choose **Check Stellar** to read the contract again. Try **Edit terms** on a new order to change prices, rates or time limits.

**Try the opposite order.** Copy the funded receipt link to a private window. Release the cap from there after its timer ends. The second browser gets a fresh Testnet account and cannot approve refunds or change recipients. In the original tab, choose **Check Stellar** and refund the tote. [A recorded two-browser run](https://stetang98.github.io/hemline/?order=4117711649475388097) shows the [cap split](https://stellar.expert/explorer/testnet/tx/27c52e0e4dd33be2c79f6ff0d2287024f6d96201d74d213fec46d9af7575edb7) before the [tote refund](https://stellar.expert/explorer/testnet/tx/af5903cb4ed5cc5d266b9c3663acc7dc94163e206526fccae3dfd43138186993).

Keep the original tab open to retain the merchant key. Reloading discards it. The browser stores up to 24 public receipts and no signing secrets. If Friendbot is unavailable, **Replay a Testnet payout** opens the recorded example immediately. Its label distinguishes saved data from live reads.

## Where item deadlines help

[**Compare return policies**](https://stetang98.github.io/hemline/store.html) · [Platform policies and pilot design](docs/field-notes.md) · [Existing alternatives](docs/landscape.md) · [Reproducible study](docs/retail-study.md)

A single long hold delays every creator. Shortening every hold can strand a buyer’s refund. **For stores** compares the longest window in each basket with separate item deadlines on the same order history.

- In the fictional USD sample, a day-10 refund for a $40 shirt arrives too late for a seven-day window. Selecting **Set minimum to 11 days** covers it. Commission on kept items becomes eligible 3.3 days earlier on average, weighted by commission amount. These are simulated eligibility dates. They do not measure actual earnings or executed payouts.
- Import an anonymized CSV in [the six-column format](src/orders.csv). Use opaque IDs, USD prices, commission in basis points and whole days since payment. A blank refund day means no recorded refund. A refund on the deadline is already late. The planner reads at most 10,000 lines and 2 MB in browser memory. The production page blocks network connections and exports a per-item report locally.
- In the public UCI Online Retail records from one UK retailer in 2010–11, 620 of 14,549 eligible multi-product invoices had matching cancellation entries for some products within 30 days. Among two-product invoices, 10 of 610 had one match. These are inferred accounting links. They cannot establish physical returns, current prevalence or adoption. [Method and limitations](docs/retail-study.md) · [Python script](research/retail.py) · [Aggregate results](evidence/retail.json)

## Follow the money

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

## Why Stellar

The checkout uses a [muxed contract address](https://developers.stellar.org/docs/build/guides/transactions/pooled-accounts-muxed-accounts-memos) starting with **W**. Its base is Hemline’s C address and its suffix is a fresh nonzero 64-bit order ID. The contract verifies both before pulling XLM with the Stellar Asset Contract. The native transfer event carries the same ID in `to_muxed_id`. An indexer can match payment to order without guessing from amounts, parsing free text or creating a recipient account for every order.

Soroban stores immutable recipients and amounts with each deadline. A native token transfer and its corresponding state change commit together. A failed recipient transfer rolls back the entire split. A repeated close cannot debit the line twice.

| Method | Who can call | Ledger rule |
| --- | --- | --- |
| `fund` | Authorized buyer | Fresh order ID, matching W route and validated terms |
| `refund` | Authorized merchant | Held line, ledger time strictly before cutoff |
| `settle` | Any fee payer | Held line, ledger time at or after cutoff |
| `get` | Public | Returns the order. The UI uses an unsigned simulation. |

All accounting uses integer stroops. Creator proceeds are `floor(gross × basis points / 10,000)`. The merchant gets the remainder. A line goes from held to either refunded or paid exactly once. The contract supports 1–16 items, 1–10,000 basis points, 1–86,400 seconds per line and at most one million test XLM per cart. The editable UI uses two demonstration items. Product and creator names are presentation labels. Only addresses, terms and status live on-chain.

**Never send directly to a W or C address.** Only `fund` creates an order. A bare transfer to the contract cannot be recovered through Hemline.

## Build and test

| Command | Scope |
| --- | --- |
| `npm run build` | Type-check and package the static app in `dist/` |
| `npm test` | Integer accounting, SDK serialization, signing, retries, negative verification cases and browser compatibility |
| `npm run e2e` | Checkout and planner at four widths, saved replays, offline failures, lookup and CSV regression checks. Build first. |
| `LIVE_TESTNET=1 npm run e2e` | Also check deployed code, perform a two-browser checkout and verify native transfers with test funds |
| `npm run rehearse` | Create another real Testnet order from Node. Does not replace reference evidence. |
| `npm run format:check` | Check application and test formatting |

On December 28, 2026, the release candidate passed 46 TypeScript tests and 16 browser tests including [this two-browser Testnet checkout](https://stetang98.github.io/hemline/?order=9133363382995376117). The Rust suite passed the same 15 cases natively and against the compiled Wasm.

The browser suite uses Chrome or Playwright Chromium. Install a browser with `npx playwright install chromium` if needed. The browser compatibility unit test reports a skip when no browser is present.

### Rebuild the contract

Use Rust 1.96.1 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1.0 for the recorded build. The recorded build uses the Stellar CLI build step. The following runs the same tests against native Rust and the optimized Wasm.

```sh
cd contract
rustup target add wasm32v1-none
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline.wasm" cargo test --locked --lib
```

Optional from the repository root, `npm run deploy:testnet` deploys a fresh instance after the Wasm build. It uses a disposable Friendbot-funded deployer and writes metadata under `.tmp/`. It leaves the public demo and its reference proof unchanged.

## Boundaries

- This is a Testnet prototype. The browser transfer verifier supports the demo’s single-invocation transaction shape and v4 metadata. A checkout tab simulates the buyer and merchant roles using different keys. Merchant-signed quotes, real wallets, product attribution, fulfillment and proof of delivery belong in a commercial integration.
- Only full-line refunds are supported. The merchant decides whether to honor a return. The clock starts at payment. There is no dispute process, late clawback, partial quantity adjustment or automatic scheduler.
- Holding gross proceeds costs the merchant liquidity. An expired item needs a caller to trigger payout. A missing recipient account must be restored or funded before retrying. Archived ledger entries may require restoration.
- The UI uses recent contract events when available. Long-lived links can lose transaction history while the current order remains readable. The countdown estimates ledger time using the browser clock.

Built by [Ste Tang](https://github.com/stetang98) · [@Stetang3438](https://x.com/Stetang3438). AI-assisted implementation, testing and research with Codex and Grok coordinated in Orca. [Original generated product art](docs/visual-assets.md). Source released under [MIT](LICENSE). Third-party libraries and fonts retain their licenses. The production build includes dependency notices and font license files.
