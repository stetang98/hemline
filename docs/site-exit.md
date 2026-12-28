# Can a creator collect if the shop goes quiet?

[Watch 60 seconds](https://stetang98.github.io/hemline/exit.mp4) · [English captions](exit.vtt) · [Save the payout file](https://stetang98.github.io/hemline/creator.html#file) · [Inspect the deployed contract](https://stellar.expert/explorer/testnet/contract/CCM47ZOG3QBX4SHOJLDOK5FVBIHDDLIDUXDE7AFSGTVQ5SIUXCT2MWIA)

**Yes, for a funded fee that survives the deadline.** In the filmed browser test we closed the shop, creator and warehouse tabs. A fourth browser opened a saved HTML file. With the site blocked, it paid the last 2 test USDC to the named creator. No original signer or app server was required at release. An unfunded promise has no such protection.

### What the ledger shows

[Order 2202154843203286069](../evidence/exit-order.json) uses the same six fictional items as the [earlier run](creator-protection.md) and a separate set of Testnet accounts. We operated every role. All balances in this table are test USDC. Sales proceeds and customer refunds stay with the shop.

| Ledger | Action | Returned to shop | Paid to creator | Held |
| --- | --- | ---: | ---: | ---: |
| [6488810](https://stellar.expert/explorer/testnet/tx/d9342fb72861ca9959c6a72440ca38a17125c451e7ee3094856b6eb82e4de8c2) | Creator signs the items, fees, deadlines, shop and returns desk | 0 | 0 | 0 |
| [6488815](https://stellar.expert/explorer/testnet/tx/7ed40845c3fc97925e9055e36d91b10cb9e1a886499e5e61c959aa33382da0d6) | Shop funds the six fees | 0 | 0 | 9 |
| [6488817](https://stellar.expert/explorer/testnet/tx/bf729f1bcf58357c0790f1140d63b95846bd82516ab53735ba6c1e94f54f5d91) | Shop asks for all six back | 0 | 0 | 9 |
| [6488820](https://stellar.expert/explorer/testnet/tx/9a7f10a1d24e165ddea72975b7af39909d18a9f8d8e209bdd89593e2a04ef713) | Returns desk confirms the first five | 7 | 0 | 2 |
| [6488830](https://stellar.expert/explorer/testnet/tx/e7acba040d07ce2a72ac9c7ca74201c766bffcbe14a8a40c2a2039b4a204f392) | Visitor pays the cap fee to the fixed creator | 7 | 2 | 0 |

The first five deadlines were 300 seconds after funding. The cap deadline was 45 seconds. A visitor called release at +75 seconds. The five transaction charges were 2,403,265, 2,865,002, 4,569, 9,219 and 8,609 stroops, totaling **0.5290664 test XLM**. This excludes deployment, account setup and exchange. It says nothing about mainnet fees or client latency.

[Verify on Stellar](https://stetang98.github.io/hemline/creator.html) checks code, current state, signatures and events against Testnet RPC. The separate [Horizon effects check](https://horizon-testnet.stellar.org/transactions/e7acba040d07ce2a72ac9c7ca74201c766bffcbe14a8a40c2a2039b4a204f392/effects) matches the same release, fee payer, asset issuer, contract debit and creator credit. Horizon effects alone cannot tie the credit to the order. Neither service reports which browser tabs were open.

[![Local payout file showing the confirmed creator credit and no remaining fees](saved-payout.png)](https://stetang98.github.io/hemline/creator.html#file)

### What the browser test shows

The [test](../e2e/mandate.spec.ts) saves the file after warehouse approval, closes three pages and opens the file in a separate context. The visitor can reach only Soroban Testnet RPC, Horizon Testnet and Friendbot. It contacts all three, with zero attempted calls to the storefront. The recording condenses pauses and presents cropped screenshots with an English synthetic voice and captions. The site itself was never taken down.

We repeated the release after sharing the account and ledger checks between the CLI and browser. Two setup attempts hit network errors before funding any commission. A fresh [second order](https://stetang98.github.io/hemline/sign.html?id=4431312675617583185) then showed a waiting state before cutoff and the [same 2 test USDC payout](https://stellar.expert/explorer/testnet/tx/3f6b55f7e0220d73b5099267447ccc339fbdb818e04e3dad33363f573123bd44) at ledger 6,489,009. We operated both tests.

For this settled example, open the [download](https://stetang98.github.io/hemline/creator.html#file) in desktop Chrome and choose **Check on Stellar**. Expect 7 returned, 2 paid and 0 held. There is no further payout. For an open order, save its own file from [the signed-order page](https://stetang98.github.io/hemline/sign.html) after funding and compare the recipient with the address you obtained independently. Only open a trusted copy. It contains executable code and public data. Never enter a secret key.

The file still needs internet and live Testnet state. It checks the pinned deployment, expected recipient, fixed six-item digest and ledger time. A release uses a new disposable fee payer. The contract fixes the recipient. Settlement can fail if the recipient cannot receive USDC. The example discards demo signing keys on close, so a credit to the demo address does not demonstrate a cash withdrawal.

### Reproduce from a local clone

Use Node 24 in a trusted clone. The [command-line client](../scripts/recover.ts) and [saved file](../src/bound/portable.ts) share [read checks](../src/bound/inspect.ts). No hosted Hemline page is needed.

```sh
npm ci
npm run verify:exit -- --offline
npm run verify:exit
npm run recover -- 2202154843203286069 GDVOTLVPXWG4XBY5NINT4RB74RARWPLLYL4LB23QZ3DJBYP33T7ID4PL
```

The first verifier checks the [saved archive](../evidence/history/exit.json) locally. It cannot establish ledger inclusion, actual execution, exact close times or present state. The live verifier needs retained history and performs four unsigned simulations. Replacing the cap and tote at funding or approval gives #19. Replacing the desk gives #17. The original terms give #4 for a duplicate.

Recovery reads current state without searching transaction history. On a fresh eligible Testnet order, append `--release` to explicitly submit a payout to its signed recipient. No submission occurs when nothing is due. For a fresh end-to-end run with **public Testnet writes**, free demo assets, Chrome, Friendbot and available USDC liquidity, run the following.

```sh
npm run build
LIVE_BOUND=1 SAVED_PAYOUT=1 npm run e2e -- mandate.spec.ts -g 'Signed item list'
```

To rebuild the filmed evidence while history is available, run this read-only command. Output goes to `.tmp/exit-2202154843203286069`.

```sh
npx tsx scripts/capture-exit.ts 2202154843203286069 \
  d9342fb72861ca9959c6a72440ca38a17125c451e7ee3094856b6eb82e4de8c2 \
  7ed40845c3fc97925e9055e36d91b10cb9e1a886499e5e61c959aa33382da0d6 \
  bf729f1bcf58357c0790f1140d63b95846bd82516ab53735ba6c1e94f54f5d91 \
  9a7f10a1d24e165ddea72975b7af39909d18a9f8d8e209bdd89593e2a04ef713 \
  e7acba040d07ce2a72ac9c7ca74201c766bffcbe14a8a40c2a2039b4a204f392
```

### Which buyer would care?

Start with a creator manager negotiating a first campaign with a retailer that already tops up an affiliate balance. The creator wants proof that money has been assigned to this order. The retailer wants to reverse just the fees on returned items and limit how much capital stays reserved. [Retailer examples](brand-deposit.md) establish the top-up workflow. [Network terms](payment-default.md) explain why a tracked commission may still depend on a later deposit. Neither shows a buyer for Hemline.

1. **Check the agreement.** Only consider a campaign paying per kept item, with a desk trusted by both sides. The creator chooses it before funding. An order-level forfeiture policy is a poor fit.
2. **Try the simpler correction first.** Replay [two closed cycles](https://stetang98.github.io/hemline/pilot.html) against shop-only adjustments and final outcomes after appeals. If the shop feed already works and there is no separate funding risk, stop. In the fictional disputed case the creator recovers $4 across two cycles, but enforcement falls short by $1.02 per cycle. A late desk can cause an overpayment.
3. **Cap any trial.** [Check the reserve](https://stetang98.github.io/hemline/pilot.html#reserve). A fictional $300 cap covers 33 concurrent $9 orders. The next one exceeds it by $6. Pause referrals before that order or agree new capacity. The planner tracks this limit locally. The contract enforces individual orders only.
4. **Decide whether to renew.** Record separately the shop’s capital-days, net cost including review and settlement, the creator’s on-time credits, incorrect reversals and new mistakes. Compare the same period with the existing process. Require the budget owner’s decision to repeat at a stated cost. A creator’s recovered fee is a transfer, never automatic savings for the shop.

We have no outside pilot or paid adoption. None of the 14 orders in the [aggregate check](merchant-check.md) qualified. A signed list cannot verify a physical parcel, identify who controls a key or force the desk to act. All assets in this prototype are valueless Testnet assets.
