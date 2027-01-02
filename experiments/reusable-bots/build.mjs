import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
process.chdir(here)
const main = dirname(
  resolve(execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()),
)
const modules = resolve(main, 'apps/desktop/node_modules')
const siblingProvider = resolve('../reusable-provider/src')
const provider = resolve(
  process.env.DAILY_PROVIDER ||
    (existsSync(siblingProvider)
      ? siblingProvider
      : '../../../025-reusable-provider-design/experiments/reusable-provider/src'),
)
const { buildSync } = createRequire(import.meta.url)(modules + '/esbuild')
const read = (f) => readFileSync(f, 'utf8')
const original = resolve(homedir(), 'Downloads/Daily-Bot与Bots-交互样板-R8')
const faces = read(original + '/Daily.html')
  .split('\n')
  .filter(
    (x) =>
      x.includes('base64,') && ['.face{', '.face.actor0{', '.face.fresh7{'].some((k) => x.startsWith(k)),
  )
if (faces.length !== 3) throw Error('Missing R8 portrait sheets')
const tokens = [
  ...read('../../docs/design/tokens-baseline.md').matchAll(/^  ([a-z0-9-]+): "(#[a-f0-9]+)"$/gm),
]
const palette = (dark) =>
  tokens
    .filter(([, k]) => k.startsWith('dark-') === dark)
    .map(([, k, v]) => '--' + k.replace('dark-', '') + ':' + v)
    .join(';')
const bundle = buildSync({
  entryPoints: ['src/app.jsx'],
  alias: { '@provider': provider },
  nodePaths: [modules],
  bundle: true,
  write: false,
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  legalComments: 'inline',
  charset: 'utf8',
})
const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"><title>Daily · 助手与能力</title>
<style>:root{${palette(false)}}:root.dark{${palette(true)}}${faces.join('\n')}${read('src/style.css')}</style>
<body><div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>
<!-- ${read(original + '/图标许可.txt')} --></body></html>`
writeFileSync('index.html', page)
console.log('Built index.html · ' + Buffer.byteLength(page) + ' bytes')
