import { build } from 'esbuild'
import { mkdir, cp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
const root = resolve(process.argv[2] || '..')
const out = resolve(root, 'dashboard')
await mkdir(out, { recursive: true })
const options = {
  bundle: true,
  minify: true,
  target: 'es2022',
  outdir: out,
  logLevel: 'info',
}
await build({
  ...options,
  entryPoints: ['src/app.js', 'src/app.css', 'src/dialog.js', 'src/atlas.js'],
})
// Leaflet plugins extend the global L. Keep both off the initial loading path.
const read = (path) => readFile(resolve('node_modules', path), 'utf8')
const bundle = async (name, paths) =>
  writeFile(out + '/' + name, (await Promise.all(paths.map(read))).join('\n'))
await bundle('map.js', [
  'leaflet/dist/leaflet.js',
  'leaflet.markercluster/dist/leaflet.markercluster.js',
])
await bundle('map.css', ['leaflet/dist/leaflet.css', 'leaflet.markercluster/dist/MarkerCluster.css'])
await bundle('licenses.txt', [
  'world-atlas/LICENSE',
  'topojson-client/LICENSE',
  'leaflet/LICENSE',
  'leaflet.markercluster/MIT-LICENCE.txt',
  '@ui-sdk/web/LICENSE',
  '@ui-sdk/core/LICENSE',
  resolve('src/wporg/licenses.txt'),
])
const source = (name) => readFile('src/' + name, 'utf8')
const search = await source('wporg/search.html')
const stats = await source('wporg/stats.html')
const dashboard = (await source('dashboard.html'))
  .replace('{{search}}', () => search)
  .replace('{{stats}}', () => stats)
const archive = (await source('wporg/archive.html')).replace('{{dashboard}}', () => dashboard)
await writeFile(
  root + '/index.html',
  (await source('index.html')).replace('{{archive}}', () => archive),
)
// File URLs are opaque origins, so the browser blocks external CSS masks.
const clearIcon = await readFile('src/wporg/assets/search-x.svg', 'base64')
const theme = (await source('wporg/theme.css')).replaceAll(
  'url(assets/search-x.svg)',
  `url(data:image/svg+xml;base64,${clearIcon})`,
)
await writeFile(out + '/theme.css', theme)
await cp('src/wporg/assets', out + '/assets', { recursive: true })
// Bundle Gutenberg's ES modules for a file:// preview, where import maps cannot load local files.
await build({
  ...options,
  entryPoints: ['src/site.js'],
  alias: { '@wordpress/interactivity': resolve('src/wporg/interactivity.js') },
})
