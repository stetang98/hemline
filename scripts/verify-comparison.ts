import joint from '../evidence/joint-order.json' with { type: 'json' }
import single from '../evidence/store-all.json' with { type: 'json' }
import type { Entry } from '../src/offers/model.ts'
import type { RecordJoint } from '../src/joint/types.ts'
import { compareRuns } from '../src/joint/comparison.ts'
import { amount } from '../src/money.ts'
const r = await compareRuns(joint as RecordJoint, single as Entry, !process.argv.includes('--offline'))
console.log(
  r.ledgers
    ? 'Stellar Testnet · RPC ledgers ' + r.ledgers.join(', ')
    : 'Local signatures and events only. No proof of inclusion, timing or current state.',
)
console.log(
  `${r.calls} calls · ${r.transfers} transfers · six store claims in each run · creator received ${amount(r.solo)} vs ${amount(r.joint)} test USDC`,
)
