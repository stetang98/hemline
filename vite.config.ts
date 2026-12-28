import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'demo-media',
      configureServer(server) {
        server.middlewares.use((req, _, next) => {
          if (req.url === '/demo.mp4' || req.url === '/cover.png') req.url = '/docs' + req.url
          next()
        })
      },
      generateBundle() {
        for (const fileName of ['cover.png', 'demo.mp4']) {
          this.emitFile({ type: 'asset', fileName, source: readFileSync('docs/' + fileName) })
        }
      },
    },
  ],
  build: { license: { fileName: 'dependencies.md' }, target: 'es2022', chunkSizeWarningLimit: 1200 },
})
