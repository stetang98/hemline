import type { Transaction } from '@stellar/stellar-sdk/base'
import type { Server } from '@stellar/stellar-sdk/rpc'

// Only read simulations are retried. A real response (including a contract error)
// ends the loop. All attempts share one deadline, even if an RPC never resolves.
export async function readSimulation(rpc: Server, tx: Transaction) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), 12000)
  })
  const until = Date.now() + 12000
  try {
    for (const delay of [0, 350, 950]) {
      if (delay) await Promise.race([deadline, new Promise((resolve) => setTimeout(resolve, delay))])
      if (Date.now() >= until) return
      const result = await Promise.race([deadline, rpc.simulateTransaction(tx).catch(() => undefined)])
      if (result || Date.now() >= until) return result
    }
  } finally {
    clearTimeout(timer)
  }
}
