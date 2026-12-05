import { defineConfig } from '@playwright/test'

const endereco = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  timeout: 75_000,
  expect: { timeout: 15_000 },
  use: { baseURL: endereco, trace: 'retain-on-failure', reducedMotion: 'reduce' },
  projects: [
    { name: 'vazio', use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
    { name: 'com-dados', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npm run build && node scripts/servir-telas.mjs',
    url: endereco,
    timeout: 300_000,
    env: {
      NUXT_PUBLIC_SUPABASE_URL: process.env.ESTUDOS_E2E_API ?? '',
      NUXT_PUBLIC_SUPABASE_KEY: process.env.ESTUDOS_E2E_CHAVE_PUBLICA ?? '',
      ESTUDOS_E2E_CHAVE_ADMIN: '',
    },
  },
})
