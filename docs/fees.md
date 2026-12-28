# Network fees for the two signed Testnet orders

**Quoting and funding accounted for over 99.5% of the network fees in each order.** The visitor paid only for settlement. Both orders incurred [fees in test XLM](https://developers.stellar.org/docs/learn/fundamentals/fees-resource-limits-metering), with 10,000,000 stroops per XLM.

| Call and fee payer    | [USDC order](../evidence/usdc-order.json) · stroops | [XLM order](../evidence/xlm-order.json) · stroops |
| --------------------- | --------------------------------------------------: | ------------------------------------------------: |
| Quote · store         |                                           2,047,969 |                                         2,036,929 |
| Fund · buyer          |                                           2,393,987 |                                         2,519,443 |
| Settle · visitor      |                                              11,764 |                                            11,318 |
| Refund · store        |                                               8,746 |                                             8,522 |
| **Four calls**        |                                       **4,462,466** |                                     **4,576,212** |
| **Total in test XLM** |                                       **0.4462466** |                                     **0.4576212** |

The store paid 2,056,715 and 2,045,451 stroops respectively across its two calls. [The snapshot](../evidence/fees.json) lists each source account, transaction hash, ledger and close time (`at` in Unix seconds).

**Scope.** The 12.00 held in escrow and the creator commission are separate from network fees. The totals exclude deployment, account setup, trustlines and the test USDC exchange. Starting balances and exchange liquidity are separate funding needs. Two Testnet observations cannot predict mainnet costs.

**Timing.** Settlement closed 30 seconds after funding in both orders. The refunds closed 45 and 35 seconds after funding respectively. These ledger intervals include the wait for the cap’s 15-second refund window to expire. Submission times and client latency are unavailable.

## Reproduce

After `npm ci`, compare the public Testnet RPC response with the snapshot, then run the offline tests.

```sh
npx tsx scripts/fees.ts | diff -u evidence/fees.json -
npx tsx --test tests/fees.test.ts
```

The [read-only script](../scripts/fees.ts) checks the network, signed envelopes, hashes, ledgers, times and successful calls. It reconciles each [transaction result](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction) (`feeCharged`) with the source’s fee debit and resource refund. The signed fee is a ceiling. If RPC history expires, the script fails. Offline tests check arithmetic and consistency only.
