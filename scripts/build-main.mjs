import { build } from 'esbuild'
import { cpSync } from 'node:fs'
const base = { bundle: true, platform: 'node', format: 'cjs', external: ['electron'], target: 'node24', logLevel: 'warning' }
await Promise.all(['main', 'preload'].map(n => build({ ...base, entryPoints: [`electron/${n}.ts`], outfile: `dist/${n}.cjs` })))
for (const f of ['pdf.mjs', 'pdf.worker.mjs']) cpSync(`node_modules/pdfjs-dist/legacy/build/${f}`, `dist/${f}`)
