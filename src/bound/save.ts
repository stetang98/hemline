export function coordinates(id: string, creator: string) {
  if (!/^[1-9][0-9]{0,19}$/.test(id) || BigInt(id) >= 1n << 64n || !/^G[A-Z2-7]{55}$/.test(creator))
    throw Error('Invalid public receipt details.')
  return id + '-' + creator
}
export async function downloadPass(id: string, creator: string) {
  const ref = coordinates(id, creator)
  const res = await fetch('./payout.html', { signal: AbortSignal.timeout(18000) })
  if (!res.ok) throw Error('Cannot download the payout file. Please retry.')
  const raw = await res.text()
  if (raw.split('data-order="HEMLINE_PUBLIC_REFERENCE"').length !== 2)
    throw Error('Missing payout template. Refresh and try again.')
  const file = new Blob([raw.replace('data-order="HEMLINE_PUBLIC_REFERENCE"', 'data-order="' + ref + '"')], {
    type: 'text/html',
  })
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.download = 'hemline-' + id + '.html'
  a.href = url
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
