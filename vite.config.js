import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

function utf8TextPlugin() {
  const setUtf8TextHeader = (req, res, next) => {
    const pathname = (req.url || '').split('?')[0]
    if (/\.(txt|md)$/i.test(pathname)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    }
    next()
  }

  return {
    name: 'utf8-text-files',
    configureServer(server) {
      server.middlewares.use(setUtf8TextHeader)
    },
    configurePreviewServer(server) {
      server.middlewares.use(setUtf8TextHeader)
    }
  }
}

export default defineConfig({
  base: '/spell/',
  plugins: [
    tailwindcss(),
    utf8TextPlugin(),
  ],
  test: {
    environment: 'jsdom',
    include: ['tests/ui/**/*.test.js'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 将 exifreader 拆分为独立 chunk，避免打入主 bundle
          if (id.includes('node_modules/exifreader')) {
            return 'exifreader';
          }
        }
      }
    }
  }
})
