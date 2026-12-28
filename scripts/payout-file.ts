import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
// Only the public order number and recipient vary. No URLs, keys or executable text are interpolated by clients.
export async function payoutFile() {
  const b = await build({
    entryPoints: ['src/bound/portable.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'inline',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const script = b.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
  const digest = createHash('sha256').update(script).digest('base64')
  return readFileSync('src/bound/portable.html', 'utf8')
    .replace('SCRIPT_DIGEST', digest)
    .replace('INLINE_CODE', () => script)
}
