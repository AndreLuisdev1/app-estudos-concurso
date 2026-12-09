import tailwindcss from '@tailwindcss/vite'
import { defineNuxtConfig } from 'nuxt/config'

const corTema = '#322047'

export default defineNuxtConfig({
  ssr: false,
  devtools: { enabled: false },
  telemetry: false,
  modules: ['@nuxt/eslint', 'shadcn-nuxt', '@vite-pwa/nuxt'],
  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      id: '/',
      name: 'Estudos da Julia',
      short_name: 'Estudos',
      lang: 'pt-BR',
      start_url: '/',
      display: 'standalone',
      theme_color: corTema,
      background_color: '#faf8fc',
      icons: [
        { src: '/icone-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    generateSW: {
      globPatterns: ['**/*.{js,css,html,png,woff2}'],
      navigateFallback: '/',
    },
  },
  css: ['~/assets/css/tailwind.css'],
  vite: { plugins: [tailwindcss()] },
  shadcn: { componentDir: '~/components/ui' },
  runtimeConfig: {
    public: {
      supabaseUrl: '',
      supabaseKey: '',
    },
  },
  typescript: {
    strict: true,
  },
  app: {
    head: {
      htmlAttrs: { lang: 'pt-BR' },
      title: 'Estudos da Julia',
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      meta: [{ name: 'theme-color', content: corTema }],
      link: [{ rel: 'apple-touch-icon', href: '/icone-192.png' }],
    },
  },
})
