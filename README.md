# Hemline · Can you get paid if the shop goes quiet?

**We closed the shop, creator and warehouse tabs. Then we blocked Hemline.** A visitor opened a saved file and released the last commission to its creator on Stellar Testnet. The caller could neither collect it nor change its destination.

[**Try the receipt**](https://stetang98.github.io/hemline/creator.html) · [**Watch 60 seconds**](https://stetang98.github.io/hemline/exit.mp4) · [**Soroban contract**](bound/src/lib.rs) · [**Can a brand afford it?**](https://stetang98.github.io/hemline/pilot.html#reserve)

[![Hemline commission receipt. Five returns sent 7 test USDC back to the shop and the remaining 2 went to the creator.](docs/creator.png)](https://stetang98.github.io/hemline/creator.html)

A [merchant reported](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041) that five of six items came back and the commission stayed at six. An ordinary adjustment can fix that. We invented a sixth claim to test the opposite risk. What protects the creator when the store wants the last fee back too?

The creator chooses the returns desk and signs the [item list](evidence/exit-manifest.json), shop, fees and deadlines. The store deposits just the commissions. Only a matching pair of timely approvals can send an item’s fee back. After its cutoff anyone can trigger payment to the named creator. The shop cannot replace the warehouse or change the list it signed. The contract cannot inspect a parcel. All four roles in these runs were operated by the builder.

### Check the receipt in a minute

1. Choose **Try the saved file** and open the downloaded HTML in desktop Chrome. Close the site and click **Check on Stellar**. The recorded order has already paid out. The file still needs internet and live Stellar services. [Browser test and source-only recovery](docs/site-exit.md).
2. Choose **Try swapping items** and **Simulate on Stellar**. Swapping the cap and tote without changing any prices fails at funding and at approval (**#19**). Changing only the desk fails with **#17**. The original order returns **#4**, already funded. All four checks are unsigned.
3. **Verify on Stellar** checks the deployed code, current state and [five transactions](evidence/exit-order.json). A second check reconciles the [credit to the creator](https://horizon-testnet.stellar.org/transactions/e7acba040d07ce2a72ac9c7ca74201c766bffcbe14a8a40c2a2039b4a204f392/effects) against Horizon. **Item list** lets you download both versions and check either file locally. **Verify saved signatures** checks the [archive](evidence/history/exit.json) if history expires. Offline evidence cannot establish ledger inclusion.
4. [Run a fresh order](https://stetang98.github.io/hemline/sign.html) or [follow four separate sessions](docs/creator-protection.md#try-four-roles). The narrated film follows the same order as the receipt, with shorter waits. The store recovered 7 test USDC, the creator received 2 and the contract held 0.

### Who would use it?

Start with a creator manager who needs a funded commitment for a kept-item campaign. Some [retailers already advertise auto-deposit](docs/brand-deposit.md). A general balance can cover other obligations first. The brand must agree to earmark each fee, accept an independent desk and [set a limit on open orders](https://stetang98.github.io/hemline/pilot.html#reserve). [Why advertiser funding matters](docs/payment-default.md). [Compare two closed cycles](https://stetang98.github.io/hemline/pilot.html) against ordinary shop adjustments first. The disputed example restores $4 to the creator over two cycles but leaves a negative enforcement budget. The [early payment comparison](docs/creator-protection.md#what-would-make-this-worth-buying) only counts a documented avoidable cost. No qualifying orders in our 14-order check, no outside pilot and no paid use.

[Buyer evidence](docs/pilot.md) · [148 public offer listings](evidence/terms.json) · [Offline ShipHero example](docs/shiphero.md) · [Excluded policies](docs/partial-policies.md) · [Match two files](https://stetang98.github.io/hemline/match.html)

## How to run

Open [Creator receipt](https://stetang98.github.io/hemline/creator.html) or use Node 24 and npm in a fresh clone. One command starts the demo.

```sh
npm ci && npm run dev -- --open /creator.html
```

Use HTTPS or localhost. No backend, environment variables, wallet or Rust installation required. This is a Stellar Testnet prototype using valueless test assets. The recorded order works without network history. Fresh runs depend on Friendbot, Horizon, Soroban RPC and available Testnet USDC liquidity.

From a fresh install, run `npm run verify:exit -- --offline` for saved signatures and the canonical file. Then run `npm run verify:exit` for current Stellar Testnet reads, the Horizon credit and four unsigned simulations. [Reproduce the filmed run](docs/site-exit.md). The [previous item-bound order](docs/creator-protection.md) is still available with `npm run verify:bound`.

## Earlier desk-only proof

Open [Creator choice](https://stetang98.github.io/hemline/mandate.html) for the earlier contract that binds a desk without an item digest. **Replay a mixed inspection** compares two returns with the same overall status and different item outcomes. [Separate inspection run](docs/pilot.md#a-separate-four-session-run) · [Mapping](docs/pilot.md#how-an-inspection-reaches-the-desk).

### Two checks in one minute

1. Choose **Try replacing the desk** and **Simulate replacement**. Leave the prefilled alternate account or enter a different valid public address. This makes two unsigned simulations against the deployed contract. The unchanged reservation on this already-funded order returns duplicate **#4**. Substituting only the desk returns mismatch **#17**. The [contract](mandate/src/lib.rs) checks terms before duplication. This is a live read, never a submitted transaction.
2. Choose **Verify five calls**. The browser checks deployed Wasm and token, the public mandate and pool, transaction signatures, events and three USDC transfers. **Check saved signatures** validates the [archived records](evidence/history/mandate.json) locally. Files alone cannot prove inclusion, close times, current state or live rejection.

| [Recorded order 12359649315523549540](evidence/mandate-order.json) | Store recovered | Creator received | Held |
| --- | ---: | ---: | ---: |
| [Creator signs desk and six terms](https://stellar.expert/explorer/testnet/tx/9cf2dacca60b2fe037eaed867400c05c22456f7ad340c03c711492307f13624b) | 0 | 0 | 0 |
| [Store funds](https://stellar.expert/explorer/testnet/tx/88854a789149df6444f0b68cc335d02c4072b06be48af8d06f2723dfff5d021c) | 0 | 0 | 9 |
| [Store claims all six](https://stellar.expert/explorer/testnet/tx/3358ac67d62221db4b62e3c76ac55e4957944746537e6735d2c5cea7cf38aa83) | 0 | 0 | 9 |
| [Desk confirms five](https://stellar.expert/explorer/testnet/tx/e5842a6617b488fcb9132b64aaaaded086f4dca9f1d5fedc95dfbf67e1510954) | 7 | 0 | 2 |
| [Visitor releases fee six](https://stellar.expert/explorer/testnet/tx/24425933c0b4fe1164061c79fc88c17352272ea2b088a6e8c4e3e4efc999c409) | 7 | 2 | 0 |

Amounts in test USDC. The five calls cost 0.4575198 test XLM, excluding deployment, setup and exchange. [Testnet contract](https://stellar.expert/explorer/testnet/contract/CAZNENCH2E6I6AOXJKXUCURD3GX7X4QG3NRSMYLD4YWXO3MUTO4DDHMD) · [Deployment and digest](evidence/mandate-deployment.json) · [Verifier](src/mandate/check.ts)

### Run a fresh order

Choose **Start new order** and **Rehearse in this tab** to control separate keys in one browser. To test real separation, use the following independent sessions. Only exchange public addresses, order numbers and public links. Keep signing tabs open. Reloading loses temporary keys.

1. The [store](https://stetang98.github.io/hemline/mandate.html?role=store) and [desk](https://stetang98.github.io/hemline/mandate.html?role=desk) each create a temporary account in a separate browser. The desk can instead connect a funded Varial Testnet wallet. This extension path has no real-wallet validation.
2. The [creator](https://stetang98.github.io/hemline/mandate.html?role=creator) confirms each address directly with its owner, signs the desk, store, fees and windows, and sends the order number and creator public address to the store. Use a new ID for any correction. Unfunded terms expire after one hour.
3. Paste the invitation and expected creator address **in the existing store tab**. Verify the named accounts independently. Test a substituted address before funding. Fund 9 test USDC and immediately claim six fees. The last fee has a 45-second deadline and the others have 300 seconds, counted from funding.
4. The desk pastes the funded link in its own tab. Match the demo warehouse file locally, confirm five items and sign. A visitor opens that link in another browser after the short deadline and releases the last fee. The creator can check the funded order from the original tab.

Open **Check warehouse line IDs** in the signed terms or invitation. For the demo, fee position N always means one unit called `HL-<order number>-N`. The importer and approval screens use the same mapping. The order and fee positions are signed. The mapping to real goods is off chain. A production integration would need to bind an agreed shipment list and quantities to the terms.

The [filmed run](https://stetang98.github.io/hemline/mandate.html?id=8048764492108478247) used four isolated browser contexts, temporary accounts and fictional shipment data. No outside party took part. Run `npm run build && LIVE_MANDATE=1 npm run e2e -- mandate.spec.ts` to create a fresh order. The [contract](mandate/src/lib.rs) handles 1–16 lines. The guided browser scenario fixes six fees for one creator.

### Who needs this?

A creator and a merchant who already work with a separate warehouse can agree on the identity allowed to confirm a return. The store keeps its checkout and customer refunds. A creator can verify the deposit and trigger payout without a marketplace worker. If the desk misses the deadline, the creator can collect the unmatched fee. The contract cannot inspect goods, verify a human identity or prevent collusion. Both parties must check address ownership independently. There is no warehouse integration, real customer payment or pilot.

**Our first merchant check produced a negative result.** Fourteen distinct orders all had one SKU. We found no nonzero affiliate fields or refund subtotals. We would keep that shop’s existing process. These statements cannot establish a broader rate of partial returns. [Private analysis instructions, aggregate counts and pilot criteria](docs/merchant-check.md) · [Warehouse mapping limits](docs/returns-fit.md)

[Compare the cost of a second signature](https://stetang98.github.io/hemline/store.html#cost) on the fictional sample or a local CSV. Enter disputed commissions on kept items and incremental operating costs separately. The sample ties up 692.20 fee dollar-days. At an illustrative 10% annual rate this requires at least $0.19 to cover financing before operations. Set the minimum to 11 days to cover the day-10 return. The threshold rises to $0.21. This compares costs across parties. A protected fee goes to the creator. The shop bears the financing cost.

### When would an agency use it?

An [agency already reconciles returns for a retailer](https://rheinwunder.com/en/services/affiliate-marketing/report/). [Awin can automate partial adjustments](https://help.awin.com/developers/docs/shopify). Use that simpler workflow if everyone accepts the shop’s data. Test Hemline where the creator wants the warehouse to have a separate vote. The question is whether an independent check changes enough decisions to justify funding and operating costs.

- **Two public reports.** A [March app review](https://apps.shopify.com/reviews/2140876) and the November merchant thread describe commissions still based on the original order after partial returns. In 100 recent public Collabs ratings, 39 had text. The March review was the only one matching both the English commission and partial-refund filters. [Review method and public IDs](docs/market.md#audit-the-evidence).
- **A broader publisher problem.** In [APMA’s UK survey](https://theapma.co.uk/download/7627/#page=27), 51% flagged declines or reversals among their main challenges. The publisher survey received 173 completions. It was self-selected and covered all causes.
- **A way to reject the product.** Compare the actual scheduled payout and costs for two closed cycles. If all corrections already happen, or reconciliation adds more costs than it prevents, keep the existing system. [Protocol and limits](docs/market.md) · [What merchants already buy](docs/alternatives-cost.md) · [Creator reports](docs/creator-voices.md)

[![The local payout check compares shop claims with warehouse receipts and flags the sixth line.](docs/match.png)](https://stetang98.github.io/hemline/match.html)

## Earlier control orders

The [previous joint flow](https://stetang98.github.io/hemline/joint.html) lets the store pick the desk. It demonstrates how a second vote changes the outcome. The new contract above gives that choice to the creator before the store can fund. Both desks approved five in the examples, so they produced the same split. [Watch the earlier three-session run](https://stetang98.github.io/hemline/joint.mp4).

### Verify a contested commission

Select **Store claims six**, then **Desk confirms five**, then **Creator paid**. Try changing the desk confirmations below the receipt. The projection is local. The signed receipt stays fixed.

| Testnet order 6454366997596513391 | Back to store | To creator | Still held |
| --- | ---: | ---: | ---: |
| [Store reserves six fees](https://stellar.expert/explorer/testnet/tx/deeeacf8851c8869cb738f4a318e63bf417534ce09b68bf97d00b4a0565dd598) | 0 | 0 | 9 |
| [Store claims all six](https://stellar.expert/explorer/testnet/tx/f65b3dfa7c134449bfba9a87d0bc139ae4d04f7c326b17db1b6796058c77b209) | 0 | 0 | 9 |
| [Desk confirms the first five](https://stellar.expert/explorer/testnet/tx/8de3ba79214eee5caa22406bde929bc1b52a6de4604417e31f3546337fd5208b) | 7 | 0 | 2 |
| [Visitor triggers payout at +60s](https://stellar.expert/explorer/testnet/tx/4e6af2a13bd955a877a7c310b539bfff2e2c5cbc7162c7111b64ae6b437ebc5f) | 7 | 2 | 0 |

Amounts in test USDC. **Verify on Stellar** or `npm run verify:joint` checks deployed code, current pool, signed calls and transfers against Testnet. **Check saved signatures** or `npm run verify:joint -- --offline` checks [archived records](evidence/history/joint.json) for consistency only. Those files cannot establish inclusion, exact ledger times or current state. RPC history and contract state can expire. [Deployment](evidence/joint-deployment.json) · [Verification code](src/joint/check.ts)

### Would a store signature alone have been enough?

Choose **Compare both orders** or run `npm run verify:comparison`. Two Testnet orders used the same six fee amounts and the same five 300-second windows plus one 45-second window. All six store claims were timely in each order.

| Authorization | Store recovered | Creator received | Left in escrow |
| --- | ---: | ---: | ---: |
| [Store alone](evidence/store-all.json) | 9 test USDC | 0 | 0 |
| [Store and desk](evidence/joint-order.json) | 7 test USDC | 2 test USDC | 0 |

In the single-signature run the store [recovered fee six first](https://stellar.expert/explorer/testnet/tx/531ee6bb0b72267235f4c494bd4a254f653445c276e52e39e59b76d7685f2ac7), five seconds after funding. In the joint run the store claimed all six at +5s. Only the desk’s five matching approvals could return funds. The [comparison](src/joint/comparison.ts) checks 12 calls and 10 transfers across the two deployments. The accounts and execution times differ. The scenario tests enforcement and cannot measure adoption or a real loss prevented. To run new orders, use `npx tsx scripts/six.ts --claim-all` and `npx tsx scripts/joint.ts` with disposable Testnet assets. Both save fresh records under `.tmp/`.

### Run a new order with separate keys

1. Choose **Run on Testnet**. By default a single tab controls distinct temporary accounts. To reproduce the video, select **Use a separate returns desk**, open the [desk](https://stetang98.github.io/hemline/joint.html?desk=1) in a second browser, create a desk account and paste its public address in the first browser.
2. Reserve 9 test USDC. Claim all six fees right away. Line six has a 45-second window and the first five have five minutes. A late approval cannot cancel an expired fee.
3. Give the desk the order link. In **Confirm receipts** open **Match a warehouse file** and load the sample JSON. Check the five selected fees and confirm. The local importer rejects duplicate IDs, unknown orders and unsupported quantities. A file never signs a transaction.
4. Open the public link in a third session. Release the last fee after its cutoff. Refresh the store view. The [filmed order](https://stetang98.github.io/hemline/joint.html?id=2487452763240056694) used separate browser contexts and a fresh ID. The public replay above has its own signed history. Reproduce with `npm run build && LIVE_JOINT=1 npm run e2e -- joint.spec.ts`.

### When two keys help

A [merchant described a six-item order with five returns](https://community.shopify.com/t/loophole-for-abuse-on-shopify-collabs/719041). We borrowed those counts. Prices, logistics, the extra claim and all parties are illustrative. There is **no merchant pilot, production integration or real payment**. Customer refunds stay with the store. [How refund and warehouse records differ](docs/returns-fit.md)

A creator needs to recognize the desk address and trust the warehouse to make its own decisions. In the earlier joint contract the store chooses the address at funding. In the creator-choice contract the creator fixes it in advance. Soroban enforces distinct accounts but cannot detect common ownership, collusion, incorrect mapping or a missing parcel. If the desk is unavailable, an unmatched fee becomes payable to the creator. A store that controls both keys gains no independent review. Our proposed first test is to replay a consenting store’s anonymized returns with its independent operator, measuring unmapped lines, disagreements and missed deadlines before asking either to fund anything.

The [joint contract](joint/src/lib.rs) stores 1–16 fees for one creator, each with a 1-second to 90-day window. Bit zero means line one. Only matching approvals strictly before the ledger cutoff pay the store. A repeated, closed or late line rejects the entire approval batch. At or after cutoff, a caller may release any still-open matured lines to the original creator. The contract takes no share. There is no scheduler or dispute resolver.

A separate fee study compared the joint order to an earlier store-only run with just five voluntary voids, a 15-second last window and the same 7/2 split. Joint approval used four calls and three transfers for **0.2580991 test XLM**. The earlier store-only execution used eight calls and seven transfers for **0.9536550 test XLM**. The rules, storage and deadlines differ. Setup and exchange are excluded. [Reproduce these two observations](docs/joint-cost.md)

## Earlier store-only and full checkout examples

[**Watch both flows**](https://stetang98.github.io/hemline/overview.mp4) · [**Replay the store-only reserve**](https://stetang98.github.io/hemline/desk.html?case=six) · [**Try full checkout**](https://stetang98.github.io/hemline/desk.html) · [**Read the signed orders contract**](offers/src/lib.rs)

| Who holds the money today? | What to put on Stellar | What stays outside |
| --- | --- | --- |
| A store already taking payments elsewhere | [Only the creator fees](https://stetang98.github.io/hemline/desk.html?case=six). The store funds and can void each fee until cutoff. | Customer checkout and refunds, attribution, return approval |
| A marketplace already holding full payments for one store per basket | [The full payment](https://stetang98.github.io/hemline/desk.html). A buyer pays once, and the contract reserves the full refund until each line expires. | Fulfillment, return approval, disputes |

One Soroban contract implements both flows. The difference is **who funds it and what each line represents**. Under either arrangement the store signs first. A creator can trigger a payout after the deadline without waiting for a marketplace scheduler. [Alternatives and tradeoffs](docs/landscape.md) · [Capital comparison](docs/merchant-decision.md)

### Check a store-only six-item order in under a minute

1. Open [order 12878207400727151889](https://stetang98.github.io/hemline/desk.html?case=six). Select **Store funds**. The same store signed and [reserved 9.00 test USDC](https://stellar.expert/explorer/testnet/tx/fbc4a2f970d6045f0ca333e6c9a382c7758d33c8675628160444c345e390612e) for one creator. The assumed prices were $10, $12, $14, $16, $18 and $20 at 10% each. The contract sees only the resulting fees and recipients.
2. Select **Five voids**. Five separate store transactions recovered **7.00** by ledger 6483942. **Creator paid** shows [an independent release](https://stellar.expert/explorer/testnet/tx/555ca0b9ef3db0ff01d956db1a313f7efea46e96e8b654aed0bd67a745fc9cc8) of the remaining **2.00** at ledger 6483943. No funds remained in this order. The store handles the customer's refunds separately.
3. **Verify on Stellar** matches 8 calls and 7 transfers to the deployed code, token, invocation sources, authorizations, events and final order. **Test a second payout** runs 12 unsigned simulations on current state. Both actions on each closed line must return contract error 12. Network failures never count as a pass.
4. After `npm ci`, run `npm run verify:six` for a live check, or `npm run proof` for local checks across the examples. [Receipt](evidence/six.json) · [Signed files](evidence/history/six.json) · [Verifier](scripts/verify-six.ts) · [Run another six-item example with temporary Testnet funds](scripts/six.ts)

### Try six new fees in a browser

1. Choose **Try six fees** on the [six-item replay](https://stetang98.github.io/hemline/desk.html?case=six). Review the six windows, then **Sign and reserve 9.00 test USDC**. Keep this tab open. It holds both the temporary store key and the mapping of private line references to fee indices.
2. **Match returns from CSV → Use five example returns** previews 7.00 for the store. Confirm the five voids. Each one is a separate, store-authorized Testnet transaction. One failure stops the run. Confirmed transactions stand. Refresh and remove closed lines before retrying.
3. Copy the new link to a private window. After 15 seconds from funding the visitor can release fee 6. Verify the final allocation. [A fresh browser run](https://stetang98.github.io/hemline/desk.html?asset=USDC&id=14510906326103476845&live=1) used a shuffled returns file and closed at ledger 6484100.

**Bring a synthetic file.** Download the example for one creator or supply a simple unquoted CSV with 1–16 rows, up to 4 KB. Use `line_ref,fee_usdc,seconds`, unique case-sensitive IDs starting with a letter, positive fees to cents and whole seconds from 1 to 7,776,000. The demo limit is 120 test USDC. Choose windows long enough for all approvals. Amounts, recipients and deadlines become public. Keep private information out.

After funding, use **Download open fees CSV**. Keep only approved returns. Preserve the header `order,line_ref,fee_usdc` and the exact order prefix. [Matching](src/offers/batch.ts) accepts reordered rows, rejects stale, duplicate or mismatched requests and rechecks each index before signing, earliest deadline first. The ledger makes the final eligibility decision. References are local labels, unverified by the contract. Store approval and customer refunds remain outside this workflow. The [browser test](e2e/batch.spec.ts) covers both a duplicate rejection and a separate release caller.

### Take a store policy from a CSV to a signed quote

In [For stores](https://stetang98.github.io/hemline/store.html) click **Set minimum to 11 days**, select A104 and click **Review test quote**. Compare a full $120 payment with $15.60 in commissions. The full-quote path keeps the exact 30 and 11 days by default. For a short run, choose **Creator fees only → 1 day → 4 sec**. This explicitly switches to 120 and 44 seconds before signing. The [recorded reserve](https://stetang98.github.io/hemline/desk.html?case=reserve) released 4.80 to a creator and returned 10.80 to the store. Check it with `npm run verify:reserve`.

For local data use **Save terms** and load the JSON inside **Create signed quote**. Only cents, basis points and days in row order travel with the versioned draft. IDs, product labels and refund history stay out. Imported prices are illustrative 1-to-1 test USDC amounts. The planner rounds commissions down to cents while the contract pays at seven decimals. A policy with fractional-cent fees cannot transfer silently between them. It remains available for comparison. Labels and origin are never certified on chain.

The full-payment composer and planner handoff handle two lines. Fee CSVs, the contract and the live receipt viewer support 1–16. For the scripted six-line case use `npx tsx scripts/six.ts`. Fee-only rehearsals use a temporary store as both signer and funder and give each creator 100% of their reserved fee. A public quote is first-come, first-served. The client requires the store to be the actual funder before reporting a store-funded reserve. The contract does not bind a particular payer in advance.

### Verify the full checkout without signing

The [first 44 seconds](docs/signed.mp4) of the [overview](docs/overview.mp4) follow [order 17852928338120672681](evidence/usdc-order.json) across three isolated browser sessions. Captions describe each role. Waiting time has been shortened. The [full checkout](https://stetang98.github.io/hemline/desk.html) opens on the third step, with **270 seconds left** to refund the tote.

| Testnet call | Ledger | What the caller did | USDC held |
| --- | ---: | --- | ---: |
| [Store quotes](https://stellar.expert/explorer/testnet/tx/671c9e3c86a3c0f030010b41e9767fa9883a2e2b6f17aa38e001860b82044c50) | 6483211 | Signed 7.20 for five minutes and 4.80 for 15 seconds | 0.00 |
| [Buyer funds](https://stellar.expert/explorer/testnet/tx/e18886a768a28b6aa9d2eda89a54fb79f13a56e9900781ed0898295f915da709) | 6483218 | Paid once, starting both clocks | 12.00 |
| [Visitor settles](https://stellar.expert/explorer/testnet/tx/63c8969e1b7c417ebbee53fee113a7af9d2fd4714a5d6f4d972ed40fd8ccbcc8) | 6483224 | At +30s, released 4.32 to the store and 0.48 to the cap creator together | 7.20 |
| [Store refunds](https://stellar.expert/explorer/testnet/tx/14b1871668f06449c8640d187be669da2c9fe7ed04fcfedc7a61114d82265d26) | 6483227 | At +45s, returned 7.20 to the original buyer. The tote commission went to zero. | 0.00 |

Choose **Store refunds** to see the final allocation. **Verify on Stellar** checks the deployed Wasm and configured asset, then reconciles invocation sources, authorizations, the payment route, ordered token events and the final state with Testnet RPC. Export the four movements and the original quote as CSV. The check reads the latest state even when replaying an earlier step.

**Check saved transaction files** independently checks direct source signatures, terms and consistency of the saved XDR, results and events. This remains useful after RPC history expires. The files alone cannot establish inclusion, execution, exact close times or current state. Live verification reports unavailable history as unverified. [Verify both signed examples from Node](scripts/verify-offers.ts) with `npm run verify:offers` or run `npm run verify:offers -- --offline` for a local check.

[Measured fees](docs/fees.md) for the four original signed USDC calls totalled **0.4462466 test XLM**, including 0.0011764 paid by the visitor. Account setup and exchange are separate. These observations cannot predict mainnet costs.

### Run a fresh transaction

1. **Store.** Select **Create signed quote** and **Sign quote on Testnet**. Keep this tab open. Each demo key lives only in the tab’s memory. A reload loses the demo store’s refund key.
2. **Buyer.** Copy the public link into a private window. Review the terms and full recipient addresses. Choose **Pay with demo buyer** and confirm. The first buyer to fund the public quote gets the receipt.
3. **Visitor.** Open that link in a third session. Once the cap clock expires choose **Release** and confirm. Anyone can pay the network fee. The contract fixes both recipients. No refund button is available to a visitor.
4. **Store.** Refresh the order using the **Refresh** button in the original tab. Refund the tote before its five minutes expire. Inspect the four calls. The same tab can also play all roles using separate keys.

Friendbot provisions temporary accounts. For test USDC the demo creates trustlines and uses a strict-receive path payment from the temporary buyer, capped at 10 test XLM per test USDC and 120 test USDC per order. Liquidity and network availability vary. Choose XLM if the exchange route is unavailable. Funding and network fees are separate from checkout proceeds.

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

Both assets have seven decimals. The signed contract allows 1–10,000 basis points, one second to 90 days per line and up to one million test units total. The checkout composer displays two items. The storage target is 120 days at three seconds per ledger, subject to the network cap. Long windows can require renewal or restoration. **Never pay a W or C address directly.** Only `fund` associates money with an order. Hemline cannot recover a direct transfer.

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

<details>
<summary>Alternative demo · Quick checkout in native XLM</summary>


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

</details>

## Build and test

| Command | Scope |
| --- | --- |
| `npm run build` | Type-check and package the static app in `dist/` |
| `npm test` | Integer accounting, SDK serialization, signing, retries, negative verification cases and browser compatibility |
| `npm run e2e` | Checkout and planner at four widths, saved replays, offline failures, lookup and CSV regression checks. Build first. |
| `npm run proof` | Check seven signed examples and the original native XLM reference using the saved data only |
| `npm run verify:bound` | Check the five calls, canonical list, Testnet state, code and four unsigned simulations. Pass `-- --offline` for saved evidence. |
| `LIVE_BOUND=1 npm run e2e` | Sign the item list in four isolated sessions, test a substitution before funding and settle the last fee |
| `npm run verify:mandate` | Check the creator nomination, five Testnet calls, payouts and unchanged vs substituted terms. Pass `-- --offline` for local consistency only. |
| `LIVE_MANDATE=1 npm run e2e` | Independent store, desk, creator and visitor sessions with a wrong creator check and an unsigned desk substitution before funding |
| `python3 -B -m unittest research.test_holdout research.test_merchant` | Merchant import and holdout tests |
| `LIVE_JOINT=1 npm run e2e` | Three isolated sessions, store claim, wrong-order rejection, shuffled desk file, settlement and store refresh |
| `LIVE_BATCH=1 npm run e2e` | Run a six-line reserve, match five returns by reference and settle from a second browser |
| `LIVE_RESERVE=1 npm run e2e` | Run the planner, a store-funded fee reserve, a visitor payout and an independent void |
| `LIVE_TESTNET=1 npm run e2e` | Also check deployed code, perform a two-browser checkout and verify native transfers with test funds |
| `LIVE_OFFERS=1 npm run e2e` | Include a three-browser test USDC checkout with trustlines, exchange, separate signers, live verification and a final reload |
| `npm run witness -- USDC` or `npm run witness -- XLM` | Execute a signed order using temporary Testnet accounts and save the receipt in `.tmp/` |
| `npm run rehearse` | Create another real Testnet order from Node. Does not replace reference evidence. |
| `npm run format:check` | Check application and test formatting |

The [item list suite](bound/src/test.rs) includes 29 cases, the [creator nomination suite](mandate/src/test.rs) includes 26 cases, the [joint suite](joint/src/test.rs) includes 21 cases, the [signed contract suite](offers/src/test.rs) includes 21 cases and the [quick checkout suite](contract/src/test.rs) includes 15. Run all five against native Rust and their release Wasm as shown below. Enable all seven live flags together for the full browser run.

The browser suite uses Chrome or Playwright Chromium. Install a browser with `npx playwright install chromium` if needed. The browser compatibility unit test reports a skip when no browser is present.

### Rebuild all five contracts

Use Rust 1.96.1 and [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.1.0 for the recorded build. The recorded build uses the Stellar CLI build step. The following runs the same tests against native Rust and the optimized Wasm.

```sh
rustup target add wasm32v1-none
cd bound
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline_bound.wasm" cargo test --locked --lib
cd ../mandate
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline_mandate.wasm" cargo test --locked --lib
cd ../joint
stellar contract build --locked
cargo test --locked --lib
HEMLINE_WASM="$PWD/target/wasm32v1-none/release/hemline_joint.wasm" cargo test --locked --lib
cd ../offers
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

- This is a Testnet prototype. The browser transfer verifier supports the demo’s single-invocation transaction shape and v4 metadata. The signed-order verifier supports direct source-account authorization. The contract has no product attribution, fulfillment or proof of delivery. None of the contracts have received a production security audit.
- Only full-line refunds are supported. The merchant handles customer refunds. A fee reversal in the current demo also requires the designated desk. The clock starts at funding. There is no dispute process, late clawback, partial quantity adjustment or automatic scheduler.
- Holding gross proceeds costs the merchant liquidity. An expired item needs a caller to trigger payout. A missing recipient account must be restored or funded before retrying. Archived ledger entries may require restoration.
- Signed orders links search retained contract events in 10,000-ledger pages within a time budget. Incomplete results have an explicit history retry. Long-lived links can lose transaction history while the current order remains readable. The countdown estimates ledger time using the browser clock.

Built by [Ste Tang](https://github.com/stetang98) · [@Stetang3438](https://x.com/Stetang3438). AI-assisted implementation, testing and research with Codex and Grok coordinated in Orca. [Original generated product art](docs/visual-assets.md). Source released under [MIT](LICENSE). Third-party libraries and fonts retain their licenses. The production build includes dependency notices and font license files.
