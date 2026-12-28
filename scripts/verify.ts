/** Read-only Testnet audit. Pass --offline for local consistency checks only. */
import assert from 'node:assert/strict'
import { Networks, rpc } from '@stellar/stellar-sdk'
import meta from '../evidence/deployment.json' with { type: 'json' }
import receipt from '../evidence/example.json' with { type: 'json' }
import snapshot from '../evidence/events.json' with { type: 'json' }
import { checkCapture, expectations } from './audit/recording.ts'
import { checkHistory, checkState } from './audit/live.ts'

function xlm(stroops: bigint) {
  const whole = stroops / 10_000_000n
  const fraction = (stroops % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

async function verify() {
  const args = process.argv.slice(2)
  const offline = args.length === 1 && args[0] === '--offline'
  if (args.length && !offline) throw new Error('Usage: npx tsx scripts/verify.ts [--offline]')
  const plan = expectations(meta, receipt)
  if (offline) {
    checkCapture(plan, snapshot)
    console.log('OFFLINE SNAPSHOT ONLY • 3 calls and 7 events consistent with the receipt.')
    console.log('Local files cannot prove inclusion, timestamps, deployment or current ledger state.')
  } else {
    const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 15_000 })
    const network = await server.getNetwork()
    assert.equal(network.passphrase, Networks.TESTNET)
    assert.ok(Number(network.protocolVersion) >= meta.protocolVersion)
    const ledger = await checkState(server, plan)
    console.log('LIVE TESTNET STATE • Ledger', ledger, '• native XLM and final order match.')
    console.log('Contract', meta.contract, '• Wasm SHA-256', meta.wasmSha256)
    const rows = await checkHistory(server, plan)
    assert.deepEqual(rows, snapshot, 'Saved event snapshot differs from live Testnet history')
    console.log('LIVE TESTNET HISTORY • Upload, deployment, 3 calls, order changes and 7 events verified.')
  }
  const { total, returned, proceeds, commission } = plan.totals
  const [refund, settle] = receipt.actions
  const [tote, cap] = receipt.order.lines
  console.log('Order', receipt.id, '→', receipt.destination)
  console.log(`Refund at ${refund.at} < ${tote.unlock} • Settlement at ${settle.at} >= ${cap.unlock}`)
  console.log(
    `${xlm(total)} XLM funded = ${xlm(returned)} refunded + ${xlm(proceeds)} seller + ${xlm(commission)} creator`,
  )
}

verify().catch((error) => {
  console.error('Audit incomplete:', error?.message ?? String(error))
  if (!process.argv.slice(2).length)
    console.error('For local snapshot checks only, use npx tsx scripts/verify.ts --offline')
  process.exitCode = 1
})
