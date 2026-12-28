import receipt from '../evidence/joint-order.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'
import { checkArchive } from '../src/joint/archive.ts'
import { liveProof } from '../src/joint/check.ts'
import { amount } from '../src/money.ts'

const order = receipt as RecordJoint
const saved = await checkArchive(order)
console.log(
  `Order ${order.id} · local consistency only · ${saved.calls} signed calls and ${saved.transfers} transfers. Files cannot prove ledger inclusion, timing or current state.`,
)
if (!process.argv.includes('--offline')) {
  const v = await liveProof(order)
  const total = v.fees.reduce((x, f) => x + BigInt(f), 0n)
  console.log(
    `Stellar Testnet · contract at ledger ${v.code.ledger}, calls through RPC ledger ${v.ledger} and final order checked. 9 USDC funded, 7 returned, 2 paid, zero held. Application fees ${amount(total)} test XLM.`,
  )
}
