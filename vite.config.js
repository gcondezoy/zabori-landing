import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { site } from './src/config/site.js'
import { businessSchema, noscriptHtml } from './src/lib/seo.js'

// Escribe en index.html los datos del negocio para Google y el resumen sin JavaScript
const seo = {
  name: 'zabori-seo',
  transformIndexHtml: () => [
    { tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(businessSchema(site)).replace(/</g, '\\u003c'), injectTo: 'head' },
    { tag: 'noscript', children: noscriptHtml(site), injectTo: 'body' },
  ],
}

export default defineConfig({ plugins: [react(), seo] })
