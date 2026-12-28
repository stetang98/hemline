import { payoutFile } from './scripts/payout-file.ts'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'demo-media',
      configureServer(server) {
        server.middlewares.use('/payout.html', async (_req, res, next) => {
          try {
            res.setHeader('Content-Type', 'text/html; charset=utf-8')
            res.end(await payoutFile())
          } catch (e) {
            next(e)
          }
        })
        server.middlewares.use((req, _, next) => {
          if (
            req.url === '/exit.mp4' ||
            req.url === '/exit.vtt' ||
            req.url === '/creator.mp4' ||
            req.url === '/creator.png' ||
            req.url === '/mandate.mp4' ||
            req.url === '/mandate.png' ||
            req.url === '/joint.mp4' ||
            req.url === '/joint.png' ||
            req.url === '/overview.mp4' ||
            req.url === '/demo.mp4' ||
            req.url === '/signed.mp4' ||
            req.url === '/desk.png' ||
            req.url === '/six.png' ||
            req.url === '/cover.png'
          )
            req.url = '/docs' + req.url
          next()
        })
      },
      transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
          // The planner imports anonymous CSVs into memory only. Even accidental network calls are blocked.
          if (ctx.server || !/(?:store|match|pilot)\.html$/.test(ctx.filename)) return html
          return html.replace(
            '<head>',
            `<head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'">`,
          )
        },
      },
      async generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'payout.html', source: await payoutFile() })
        for (const fileName of [
          'exit.mp4',
          'exit.vtt',
          'creator.mp4',
          'creator.png',
          'mandate.mp4',
          'mandate.png',
          'joint.mp4',
          'joint.png',
          'cover.png',
          'desk.png',
          'six.png',
          'demo.mp4',
          'signed.mp4',
          'overview.mp4',
        ]) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync('docs/' + fileName) })
        }
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        creator: 'creator.html',
        sign: 'sign.html',
        mandate: 'mandate.html',
        joint: 'joint.html',
        store: 'store.html',
        match: 'match.html',
        pilot: 'pilot.html',
        desk: 'desk.html',
      },
    },
    license: { fileName: 'dependencies.md' },
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
})
