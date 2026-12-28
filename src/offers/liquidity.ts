import { Asset, Networks, Operation, TransactionBuilder } from '@stellar/stellar-sdk/base'
import { Server } from '@stellar/stellar-sdk/rpc'
import { confirm } from '../chain/testnet.ts'
import type { Signer } from './accounts.ts'
import { issuer } from './model.ts'
import { amount } from '../money.ts'
import { demoLimit, limitText } from '../offers/model.ts'

/** Only called for a new, disposable demo buyer. Never use the visitor's extension for an exchange. */
export async function loadTestUSDC(buyer: Signer, needed: bigint) {
  if (needed <= 0n || needed > demoLimit) throw Error(`The demo can request up to ${limitText} test USDC.`)
  const server = new Server('https://soroban-testnet.stellar.org', { timeout: 12000 })
  const acct = await server.getAccount(buyer.address)
  const tx = new TransactionBuilder(acct, { networkPassphrase: Networks.TESTNET, fee: '10000' })
    .addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: amount(needed * 10n),
        destination: buyer.address,
        destAsset: new Asset('USDC', issuer),
        destAmount: amount(needed),
        path: [],
      }),
    )
    .setTimeout(60)
    .build()
  const signed = await buyer.sign(tx)
  const hash = Array.from(signed.hash(), (byte) => byte.toString(16).padStart(2, '0')).join('')
  const result = await server.sendTransaction(signed)
  if (result.status === 'ERROR' || result.status === 'TRY_AGAIN_LATER')
    throw Error('Testnet has no available USDC route. Try a smaller quote or choose XLM.')
  try {
    return await confirm({ hash, maxTime: Number(signed.timeBounds?.maxTime) })
  } catch {
    throw Error('Could not confirm the Testnet USDC exchange. Check the account or use a new XLM demo.')
  }
}
