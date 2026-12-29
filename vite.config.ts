import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cpSync } from 'node:fs'

export default defineConfig({ plugins: [react(), { name: 'pdf-assets', closeBundle() { for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`node_modules/pdfjs-dist/${d}`, `dist/renderer/pdf/${d}`, { recursive: true }) } }], base: '/', build: { outDir: 'dist/renderer', emptyOutDir: true, chunkSizeWarningLimit: 4000, target: 'chrome140' } })
