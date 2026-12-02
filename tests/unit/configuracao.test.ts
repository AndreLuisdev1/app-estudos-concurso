import { describe, expect, it } from 'vitest'
import configuracao from '../../nuxt.config'

describe('base do Nuxt', () => {
  it('usa uma SPA com verificação estrita de tipos', () => {
    expect(configuracao.ssr).toBe(false)
    expect(configuracao.typescript?.strict).toBe(true)
  })
})
