import { describe, expect, it } from 'vitest'
import { lembretesEstudo, progressoEstudo } from '../../app/lib/progresso-estudo'

describe('progresso de estudo', () => {
  it('limita o progresso visual sem alterar as contagens do banco', () => {
    expect(progressoEstudo(22, 20)).toEqual({ maximo: 20, valor: 20 })
    expect(progressoEstudo(2, 20)).toEqual({ maximo: 20, valor: 2 })
    expect(progressoEstudo(0, 0)).toEqual({ maximo: 1, valor: 0 })
  })

  it('traduz os lembretes da RPC', () => {
    expect(lembretesEstudo.meta_cumprida).toBe('Meta de hoje cumprida!')
    expect(lembretesEstudo.faca_treino).toContain('Treino')
  })
})
