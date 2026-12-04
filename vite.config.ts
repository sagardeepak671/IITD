import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

function offlineSnapshot(): Plugin {
  let output: string
  return {
    name: 'iitd-offline-snapshot',
    apply: 'build',
    configResolved(config) { output = resolve(config.root, config.build.outDir) },
    async closeBundle() {
      const files = ['index.html', 'data/campus.json', 'data/terrain.json', 'data/landscape.json', 'data/sources.json', 'data/coverage.json', 'data/NOTICE.txt', 'assets/atlas.svg']
      const built = (await readdir(resolve(output, 'assets'))).filter(file => /\.(js|css)$/.test(file))
      files.push(...built.map(file => 'assets/' + file))
      const hash = createHash('sha256')
      for (const file of files) hash.update(await readFile(resolve(output, file)))
      const worker = await readFile(new URL('./scripts/offline-worker.js', import.meta.url), 'utf8')
      hash.update(worker)
      const cache = '\x27iitd-atlas-\x27 + self.registration.scope + \x27-' + hash.digest('hex').slice(0, 15) + '\x27'
      await writeFile(resolve(output, 'offline.js'), worker
        .replace("'__CACHE_NAME__'", cache)
        .replace('/* ASSET_LIST */ []', JSON.stringify(files)))
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [offlineSnapshot()],
  build: {
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined },
    },
  },
})
