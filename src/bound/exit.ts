import sample from '../../evidence/exit-order.json' with { type: 'json' }
import archive from '../../evidence/history/exit.json' with { type: 'json' }
import { challenge, liveProof, localProof, creditForRelease } from './check.ts'
import type { RecordJoint } from '../joint/types.ts'
const r = sample as RecordJoint & { pool: { manifest: string } }
export const swapTest = () => challenge(4, 5, r)
export const localExit = () => localProof(r, archive)
export const liveExit = () => liveProof(r, archive)
export const checkPayout = (fees: string[]) => creditForRelease(r, fees)
