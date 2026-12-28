/** All cells come from validated data. Never emit a spreadsheet formula or lose a full-width order ID. */
export function csv(lines: Array<Array<string | number>>) {
  return (
    lines
      .map((line) =>
        line
          .map((raw) => {
            let cell = String(raw)
            if (/^[\s]*[=+\-@]/.test(cell)) cell = "'" + cell
            return '"' + cell.replaceAll('"', '""') + '"'
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  )
}

export function downloadCSV(filename: string, contents: string) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }))
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
