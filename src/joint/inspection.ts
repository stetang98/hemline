import { unitId } from './returns.ts'

// Local test fixture for selected fields of the public Return Audit schema.
// The retail system must map its identifiers to the test order BEFORE this step.
// Nothing here authenticates a webhook or decides a shopper's refund.
export function inspection(id: string, n: number, passed: number) {
  return {
    event: passed === (1 << n) - 1 ? 'passed_audit' : 'failed_audit',
    retailerID: 'HL-DEMO',
    happyReturnsReturnID: 'RETURN-' + id,
    items: Array.from({ length: n }, (_, i) => ({
      happyReturnsItemID: 'UNIT-' + id + '-' + (i + 1),
      orderID: 'HL-' + id,
      orderLineItemID: unitId(id, i),
      auditStatus: passed & (1 << i) ? 'passed_audit' : 'failed_audit',
    })).reverse(),
  }
}

export function propose(id: string, n: number, event: ReturnType<typeof inspection>) {
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    n > 16 ||
    !event ||
    event.retailerID !== 'HL-DEMO' ||
    event.happyReturnsReturnID !== 'RETURN-' + id ||
    !Array.isArray(event.items) ||
    event.items.length !== n
  )
    throw Error('Only complete, mapped test inspections are supported.')
  if (event.event === 'pending_audit') throw Error('Wait for the final inspection.')
  const units = inspection(id, n, 0).items.reverse()
  let passed = 0,
    seen = 0
  for (const item of event.items) {
    const i = units.findIndex((u) => u.orderLineItemID === item?.orderLineItemID)
    if (
      i < 0 ||
      item.orderID !== units[i].orderID ||
      item.happyReturnsItemID !== units[i].happyReturnsItemID ||
      seen & (1 << i)
    )
      throw Error('Duplicate or inconsistent item mapping.')
    seen |= 1 << i
    if (item.auditStatus === 'passed_audit') passed |= 1 << i
    else if (item.auditStatus !== 'failed_audit') throw Error('Only final item decisions can be reviewed.')
  }
  if (event.event !== (passed === seen ? 'passed_audit' : 'failed_audit'))
    throw Error('Return and item outcomes disagree.')
  return passed
}
