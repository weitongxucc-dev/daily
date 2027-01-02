import {readFileSync, writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve,dirname} from 'node:path'
process.chdir(dirname(fileURLToPath(import.meta.url)))
const common=execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()
const desktop=createRequire(resolve(common,'../apps/desktop/package.json'))
const {buildSync}=desktop('esbuild')
const js=buildSync({entryPoints:['src/main.js'],bundle:true,write:false,charset:'utf8',format:'iife'}).outputFiles[0].text
const read=f=>readFileSync(f,'utf8')
writeFileSync('index.html',`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>Daily · 模型与执行引擎</title>
<style>${read('src/tokens.css')}${read('src/faces.css')}</style></head>
<body><div id="app"></div><dialog id="modal"></dialog>
<script>${js}</script>
<!-- ${read('LICENSE-icons.txt').replaceAll('---','—')} -->
</body></html>
`)
