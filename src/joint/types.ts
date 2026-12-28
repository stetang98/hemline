export type Pool = {
  store: string
  desk: string
  creator: string
  fees: string[]
  cutoffs: number[]
  opened: number
  store_ok: number
  desk_ok: number
  voided: number
  paid: number
}
export type Step = {
  hash: string
  ledger: number
  at: number
  kind: 'reserve' | 'approve' | 'release'
  source: string
  mask: number
}
export type RecordJoint = { id: string; pool: Pool; steps: Step[] }
