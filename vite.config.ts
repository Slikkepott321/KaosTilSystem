import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const basePath = process.env.BASE_PATH || '/'
const assetPath = (path: string) =>
  `${basePath.replace(/\/$/, '')}/${path.replace(/^\//, '')}`.replace(/^\/\//, '/')

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'pwa-192.png', 'pwa-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'KaosTilSystem',
        short_name: 'KaosTilSystem',
        description: 'Gratis PWA for lokalt arkiv, OCR, PDF, smart søk og flashcards.',
        theme_color: '#123C3C',
        background_color: '#F7F4EF',
        display: 'standalone',
        orientation: 'portrait',
        scope: assetPath('/'),
        start_url: assetPath('/app'),
        icons: [
          {
            src: assetPath('/pwa-192.png'),
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: assetPath('/pwa-512.png'),
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: assetPath('/pwa-512.png'),
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallback: assetPath('/index.html'),
        globPatterns: ['**/*.{js,mjs,wasm,css,html,ico,png,svg,webmanifest,gz}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
      },
    }),
  ],
})
