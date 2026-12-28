import { checkCreator } from '../src/mandate/check.ts'
import { testSwap } from '../src/mandate/session.ts'
import { consent } from '../src/mandate/terms.ts'
import { amount } from '../src/money.ts'
import receipt from '../evidence/mandate-order.json' with { type: 'json' }
import type { RecordJoint } from '../src/joint/types.ts'

import rehearsal from '../evidence/inspection-order.json' with { type: 'json' }
import history from '../evidence/history/inspection.json' with { type: 'json' }
import { inspection, propose } from '../src/joint/inspection.ts'
import assert from 'node:assert/strict'
const inspect = process.argv.includes('--inspection')
const r = (inspect ? rehearsal : receipt) as RecordJoint
if (inspect) {
  const mask = propose(r.id, 6, inspection(r.id, 6, 31))
  assert.equal(mask, r.pool.desk_ok)
  assert.equal(mask, r.steps[3].mask)
  console.log(
    'Synthetic inspection matches the signed desk vote on order',
    r.id,
    '· no proof of physical goods or operator independence.',
  )
}
const { calls, transfers, online } = await checkCreator(
  r,
  !process.argv.includes('--offline'),
  inspect ? history : undefined,
)
console.log(
  `${calls} signed calls · ${transfers} transfers · 9 test USDC deposited, 7 returned, 2 to creator, zero held`,
)
if (online) {
  const { ledger, code, control } = await testSwap(r.id, consent(r).mandate, r.steps[4].source, true)
  console.log(
    `Testnet RPC ledger ${online.ledger} · ${online.code.bytes} Wasm bytes · ${amount(online.charged)} test XLM for five calls. Unsigned replacement simulation returned #${code} at ledger ${ledger}. Unchanged terms returned duplicate #${control?.code} at ledger ${control?.ledger}.`,
  )
} else console.log('Local consistency only. No proof of inclusion, timing, live rejection or current state.')
