import { amount } from '../money.ts'
import type { Terms } from '../types.ts'
import { demoLimit, parseMoney, total, verifyTerms, type Entry } from './model.ts'
import { isReserve } from './reserve.ts'

export type Batch = { refs: string[]; terms: Terms[] }
export type BoundBatch = Batch & { order: string; seller: string; opened: number }
export const exampleFees =
  'line_ref,fee_usdc,seconds\nK7N2,1.00,300\nW9X3,1.20,300\nD3R4,1.40,300\nF4P8,1.60,300\nY7S5,1.80,300\nC2T6,2.00,15\n'

function rows(text: string, header: string) {
  if (text.length > 4096) throw Error('Choose a CSV up to 4 KB.')
  const [first, ...body] = text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/)
  if (first !== header || body.length < 1 || body.length > 16)
    throw Error('Use the header ' + header + ' followed by 1 to 16 rows.')
  return body.map((line) => {
    const cells = line.split(',')
    if (cells.length !== header.split(',').length)
      throw Error('Use simple, unquoted columns and one row per fee.')
    return cells
  })
}
export function parseFees(text: string): Batch {
  const refs: string[] = []
  const terms = rows(text, 'line_ref,fee_usdc,seconds').map(([ref, price, time]) => {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,23}$/.test(ref))
      throw Error('Use short anonymous references starting with a letter.')
    if (refs.includes(ref)) throw Error('Duplicate line reference.')
    refs.push(ref)
    if (!/^[1-9]\d{0,6}$/.test(time) || Number(time) > 7776000)
      throw Error('Use whole seconds from 1 to 7,776,000.')
    return { creator: '', gross: parseMoney(price), bps: 10000, window: Number(time) }
  })
  if (total(terms) > demoLimit) throw Error('Keep the total at or below 120 test USDC.')
  return { refs, terms }
}
// Bind the private line mapping once, after confirmation. Nothing in the public quote proves a local label.
export function bindBatch(b: Batch, e: Entry): BoundBatch {
  if (
    e.currency !== 'USDC' ||
    !isReserve(e) ||
    b.refs.length !== b.terms.length ||
    new Set(b.refs).size !== b.refs.length
  )
    throw Error('Cannot match the store reserve.')
  const creator = e.quote.terms[0].creator
  const terms = b.terms.map((t) => ({ ...t, creator }))
  verifyTerms(terms, e.quote.terms)
  return { refs: [...b.refs], terms, order: e.id, seller: e.quote.seller, opened: e.order!.opened }
}
export function returnFile(b: BoundBatch, indices: number[]) {
  return (
    [
      'order,line_ref,fee_usdc',
      ...indices.map((i) => 'order-' + b.order + ',' + b.refs[i] + ',' + amount(BigInt(b.terms[i].gross))),
    ].join('\n') + '\n'
  )
}
export function matchReturns(b: BoundBatch, e: Entry, text: string, at: number) {
  if (
    !Number.isSafeInteger(at) ||
    e.id !== b.order ||
    e.quote.seller !== b.seller ||
    e.order?.opened !== b.opened ||
    e.currency !== 'USDC' ||
    !isReserve(e)
  )
    throw Error('Reopen the original store reserve.')
  verifyTerms(b.terms, e.quote.terms)
  const indices: number[] = []
  for (const [order, ref, value] of rows(text, 'order,line_ref,fee_usdc')) {
    const i = b.refs.indexOf(ref)
    if (order !== 'order-' + e.id || i < 0) throw Error('Unknown order or line reference.')
    if (indices.includes(i)) throw Error('Duplicate return. Keep one row per line.')
    if (parseMoney(value) !== b.terms[i].gross) throw Error('Fee differs from the signed amount.')
    const line = e.order.lines[i]
    if (line.status !== 0) throw Error('Fee ' + (i + 1) + ' already closed. Remove it and retry.')
    if (at >= line.unlock) throw Error('Fee ' + (i + 1) + ' reached its deadline. Remove it and retry.')
    indices.push(i)
  }
  return indices.sort((i, j) => b.terms[i].window - b.terms[j].window || i - j)
}
