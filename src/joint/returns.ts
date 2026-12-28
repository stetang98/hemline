export const unitId = (order: string, index: number) => 'HL-' + order + '-' + (index + 1)

/** Local projection of Return Update fields. An operator must map partner IDs beforehand.
 * Test orders use one physical unit per fee. The file is a proposal and never a signature. */
export function warehouseFile(id: string, n: number, mask: number) {
  const key = 'HL-' + id
  return JSON.stringify(
    {
      webhook_type: 'Return Update',
      partner_order_id: key,
      items: Array.from({ length: n }, (_, i) => ({
        partner_line_item_id: unitId(id, i),
        quantity: 1,
        quantity_received: (mask >> i) & 1,
      })).reverse(),
    },
    null,
    2,
  )
}
export function received(id: string, n: number, raw: string) {
  if (raw.length > 8192) throw Error('Use a return file up to 8 KB.')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('Use a valid JSON return file.')
  }
  const key = 'HL-' + id
  if (data?.webhook_type !== 'Return Update' || data?.partner_order_id !== key)
    throw Error('Wrong event or partner order.')
  if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > n)
    throw Error('Expected one item per returned line.')
  let mask = 0,
    seen = 0
  const ids = Array.from({ length: n }, (_, i) => unitId(id, i))
  for (const item of data.items) {
    const i = ids.indexOf(item?.partner_line_item_id)
    if (i < 0) throw Error('Unmapped partner line. Check your IDs.')
    if (seen & (1 << i)) throw Error('Duplicate partner line.')
    if (item.quantity !== 1 || ![0, 1].includes(item.quantity_received))
      throw Error('Expected one unit per line and a received count of 0 or 1.')
    seen |= 1 << i
    if (item.quantity_received) mask |= 1 << i
  }
  return mask
}
