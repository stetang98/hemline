# Hemline

[**Try the checkout**](https://stetang98.github.io/hemline/) · [**Watch the 44-second demo**](https://stetang98.github.io/hemline/demo.mp4) · [**Inspect a settled order**](https://stetang98.github.io/hemline/?order=4206040964359205599) · [**Read the contract**](contract/src/lib.rs)

[![Hemline. Return the tote. Pay the cap’s creator.](docs/cover.png)](https://stetang98.github.io/hemline/)

A shopper buys a tote recommended by Juno and a cap recommended by Remy. The tote comes back. Should Remy wait for someone else’s return to clear?

**Hemline gives each item in a single payment its own return window.** A merchant can refund an item in full before its cutoff. After the cutoff anyone can release its fixed merchant and creator shares. The creator of a returned item never has to send an advance back.

Built for small creator storefronts on **Stellar Testnet** during Stellar Hacks — Full Orbit. The products, people and return policies are illustrative. Payments, authorizations, asset transfers and order state are real Testnet operations. No commercial partnership, sales or live pilot is claimed. [Merchant research and proposed pilot](docs/field-notes.md)

## How to run

Open the [live demo](https://stetang98.github.io/hemline/) or run this command at the root of a fresh clone with Node 24 and npm.

```sh
npm ci && npm run dev
```

Open the local URL printed by Vite. No environment variables, wallet, keys, Rust toolchain or backend are needed to use the checkout. Use a modern browser on HTTPS or localhost. The browser talks directly to Stellar Testnet RPC and Friendbot. **Use test funds only.**

### Try it in a minute

1. Choose **Pay 120.00 XLM**. Friendbot provisions a disposable buyer. A setup transaction creates the merchant, creator and fee-payer accounts. The buyer funds both lines in one native XLM transfer.
2. **Refund** the Market Tote in the original tab within five minutes. Only the merchant can approve that refund.
3. Once the Studio Cap’s 15 seconds pass, select **Release**. The ledger decides eligibility. If a ledger is still closing, retry a few seconds later.
4. Inspect the receipt, then choose **Check Stellar** to read the contract again. Try **Edit terms** on a new order to change prices, rates or time limits.

**Try the opposite order.** Copy the funded receipt link to a private window. Release the cap from there after its timer ends. The second browser gets a fresh Testnet account and cannot approve refunds or change recipients. In the original tab, choose **Check Stellar** and refund the tote. [A recorded two-browser run](https://stetang98.github.io/hemline/?order=4117711649475388097) shows the [cap split](https://stellar.expert/explorer/testnet/tx/27c52e0e4dd33be2c79f6ff0d2287024f6d96201d74d213fec46d9af7575edb7) before the [tote refund](https://stellar.expert/explorer/testnet/tx/af5903cb4ed5cc5d266b9c3663acc7dc94163e206526fccae3dfd43138186993).

Keep the original tab open to retain the merchant key. Reloading discards it. The browser stores up to 24 public receipts and no signing secrets. If Friendbot is unavailable, **View a completed order** opens the recorded example immediately. Its label distinguishes saved data from live reads.

## Follow the money

Reference order **4206040964359205599** used Protocol 30. [Deployment](evidence/deployment.json) · [Receipt](evidence/example.json) · [Event and invocation XDR](evidence/events.json)

| Testnet transaction | Ledger | Effect in test XLM | Escrow remaining |
| --- | ---: | --- | ---: |
| [Fund](https://stellar.expert/explorer/testnet/tx/aea013e49dc40ef5508f7bc6f287d3e4858b5e7afae7138f482b1ce52de25e74) | 6481804 | Buyer sends 120.00 | 120.00 |
| [Refund item 0](https://stellar.expert/explorer/testnet/tx/11d943a3453b606102a5c1e378fb87ee24b31d7e964448802bb278002ca62f61) | 6481805 | Buyer gets 72.00 back | 48.00 |
| [Settle item 1](https://stellar.expert/explorer/testnet/tx/125ebd9cedcb77b8e082dc1f75c828cbc6e007b5543d09a3875a643f66a63df2) | 6481809 | Store gets 43.20 and Remy gets 4.80 | 0.00 |

Network fees and setup balances are separate. The [video](docs/demo.mp4) records another browser run, order [1009172357603999537](https://stetang98.github.io/hemline/?order=1009172357603999537), with waits shortened.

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
| `npm run e2e` | Local production UI at four widths plus a simulated faucet failure. Build first. |
| `LIVE_TESTNET=1 npm run e2e` | Also run a live two-browser checkout with two free faucet requests |
| `npm run rehearse` | Create another real Testnet order from Node. Does not replace reference evidence. |
| `npm run format:check` | Check TypeScript and application styles |

The browser suite uses Chrome or Playwright Chromium. Install a browser with `npx playwright install chromium` if needed. The browser compatibility unit test reports a skip when no browser is present.

### Rebuild the contract

Use Rust 1.96.1 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1.0 for the recorded build. The SDK requires the Stellar CLI build step. The following runs the same tests against native Rust and the optimized Wasm.

```sh
cd contract
rustup target add wasm32v1-none
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline.wasm" cargo test --locked --lib
```

Optional from the repository root, `npm run deploy:testnet` deploys a fresh instance after the Wasm build. It uses a disposable Friendbot-funded deployer and writes metadata under `.tmp/`. It leaves the public demo and its reference proof unchanged.

## Boundaries

- This is a Testnet prototype. A checkout tab simulates the buyer and merchant roles using different keys. Merchant-signed quotes, real wallets, product attribution, fulfillment and proof of delivery belong in a commercial integration.
- Only full-line refunds are supported. The merchant decides whether to honor a return. The clock starts at payment. There is no dispute process, late clawback, partial quantity adjustment or automatic scheduler.
- Holding gross proceeds costs the merchant liquidity. An expired item needs a caller to trigger payout. A missing recipient account must be restored or funded before retrying. Archived ledger entries may require restoration.
- The UI uses recent contract events when available. Long-lived links can lose transaction history while the current order remains readable. The countdown estimates ledger time using the browser clock.

Built by [Ste Tang](https://github.com/stetang98) · [@Stetang3438](https://x.com/Stetang3438). AI-assisted implementation, testing and research with Codex and Grok coordinated in Orca. [Original generated product art](docs/visual-assets.md). Source released under [MIT](LICENSE). Third-party libraries and fonts retain their licenses. The production build includes dependency notices and font license files.
