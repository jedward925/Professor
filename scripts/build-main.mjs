import { build } from 'esbuild'
const base = { bundle: true, platform: 'node', format: 'cjs', external: ['electron'], target: 'node24', logLevel: 'warning' }
await Promise.all(['main', 'preload'].map(n => build({ ...base, entryPoints: [`electron/${n}.ts`], outfile: `dist/${n}.cjs` })))
