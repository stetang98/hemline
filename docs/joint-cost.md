# Testnet fees for two six-line orders

The [store-only run](../evidence/six.json) incurred **0.9536550 test XLM** in application transaction fees. The [joint run](../evidence/joint-order.json) incurred **0.2580991 test XLM**. Both reserved 9 test USDC, returned 7 to the store for five lines and paid 2 to the creator for the sixth. Neither left funds in escrow.

| Observed on Testnet | Store only | Joint |
| --- | ---: | ---: |
| Application calls | 8 | 4 |
| USDC transfers | 7 | 3 |
| XLM fee debits in stroops | 10,995,474 | 2,982,943 |
| XLM resource refunds in stroops | 1,458,924 | 401,952 |
| **Net charged in stroops** | **9,536,550** | **2,580,991** |
| Store paid | 9,527,381 | 2,563,401 |
| Returns desk paid | No desk | 9,012 |
| Visitor paid | 9,169 | 8,578 |
| Creator paid | 0 | 0 |

One test XLM equals 10,000,000 stroops. These totals cover only the successful application calls below. Deployment, account provisioning, balances held in reserve, trustlines and exchanging test XLM for test USDC are outside the comparison. The returned USDC and the XLM resource refunds are separate flows.

## What changed

| Store-only calls | Net stroops | Joint calls | Net stroops |
| --- | ---: | --- | ---: |
| Store quotes | 4,356,994 | Store reserves | 2,559,038 |
| Store funds its own quote | 5,125,002 | Store approves all six | 4,363 |
| Store refunds five lines separately | 5 × 9,077 | Desk approves five | 9,012 |
| Visitor settles line six | 9,169 | Visitor releases line six | 8,578 |

Most of the 6,955,559-stroop difference arose at opening. The [store-only contract](../offers/src/lib.rs) persisted a quote and an order in two calls costing 9,481,996 stroops together. The [joint contract](../joint/src/lib.rs) opened one persistent pool in a single call. Both made one deposit and one creator payment. The joint desk approval triggered one combined transfer back to the store, replacing five separate returns in the first run.

The store could void a line alone in the first run. In the second, both the store and a distinct desk had to approve the line strictly before its cutoff. The desk withheld approval on line six. Either workflow allowed anyone to trigger payout at or after the cutoff. The first five windows lasted 300 seconds in both runs. Line six unlocked **15 seconds after funding** in the first and **45 seconds after reservation** in the second.

These were separate orders on different deployments and ledgers. Storage, authorization, timing and batching all changed. The observations cannot isolate the effect of batching or predict costs for other orders or networks.

## Reproduce the snapshot

From the repository root after `npm ci`, run the read-only comparison while Testnet RPC retains the transactions. The second command runs offline.

```sh
npx tsx scripts/compare-joint.ts | diff -u evidence/joint-cost.json -
npx tsx --test tests/compare-joint.test.ts
```

The [script](../scripts/compare-joint.ts) checks both deployments, compares [verifyTrail](../src/offers/trail.ts) with the signed store archive and calls [liveProof](../src/joint/check.ts) for the joint order. It reads the same transactions again to match each signed source, hash, ledger and close time. Each native XLM fee debit and refund must match the transaction metadata and reconcile to the result’s `feeCharged`. The signed fee sets a ceiling.

The [saved JSON](../evidence/joint-cost.json) lists each call in receipt order. All money fields are decimal strings in XLM stroops. Subtract the positive `refund` from `debit` to get `feeCharged`. The `usdcTransfers` field counts USDC transfer events. Missing or inconsistent live evidence stops the script before it prints a report. Offline checks can establish internal consistency only.
