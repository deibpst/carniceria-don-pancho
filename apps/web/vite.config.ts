import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // 'prompt': el service worker nuevo espera a que el usuario acepte (no recarga con un formulario a medias).
      registerType: 'prompt',
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Carnicería Don Pancho',
        short_name: 'Don Pancho',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        // El manifest no lee variables CSS: mismos valores que --color-bg del tema claro.
        background_color: '#ffffff',
        theme_color: '#ffffff',
        // Íconos del usuario (src/192x192x.png, src/512x512.png) con esquinas redondeadas ya dibujadas: solo 'any' (maskable las redondearía dos veces).
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        ],
      },
      workbox: {
        // Solo el shell. Los TTF, el logo del PDF y pdfmake no se precachean: el PDF necesita datos de la API (sin conexión no sirve).
        globPatterns: ['**/*.{js,css,html,woff2}'],
        globIgnores: ['**/pdfmake-*.js'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api/], // la API nunca se sirve desde la caché del service worker
      },
    }),
  ],
  server: {
    // La web llama siempre a rutas relativas /api/*; en dev Vite las manda a la API sin el prefijo.
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
})
