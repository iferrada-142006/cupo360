import { defineConfig, Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Precarga la fuente latina (alojada en el proyecto) para que el texto no espere al CSS.
const precargaFuente = (): Plugin => ({
  name: 'precarga-fuente',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      const f = Object.keys(ctx.bundle ?? {}).find(k => /atkinson-hyperlegible-next-latin-wght-normal.*\.woff2$/.test(k))
      return f ? html.replace('</head>', `  <link rel="preload" as="font" type="font/woff2" crossorigin href="/${f}" />\n  </head>`) : html
    },
  },
})
export default defineConfig({
  plugins: [react(), precargaFuente()],
  server: { proxy: { '/api': 'http://127.0.0.1:8360' } },
})
