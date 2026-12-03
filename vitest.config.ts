import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: ['app/lib/**/*.ts', 'supabase/functions/_shared/{citacoes,embaralhar,fatiamento}.ts'],
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
})
