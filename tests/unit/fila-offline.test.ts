import { describe, expect, it } from 'vitest'
import { acaoSincronizacao, tamanhoPacoteOffline, type EventoOffline } from '../../app/lib/fila-offline'

describe('estudo offline', () => {
  const resposta: EventoOffline = { tipo: 'resposta', id: 'r', questao: 'q', quando: '2026-01-01T00:00:00Z', alternativa: 'A' }
  const contestacao: EventoOffline = { tipo: 'contestacao', id: 'c', questao: 'q', quando: resposta.quando, motivo: null }

  it('limita o pacote ao saldo de novas e a trinta questões', () => {
    expect(tamanhoPacoteOffline(55)).toBe(30)
    expect(tamanhoPacoteOffline(7)).toBe(7)
    expect(tamanhoPacoteOffline(0)).toBe(0)
  })

  it('diferencia confirmação, duplicata, teto e erro recuperável', () => {
    expect(acaoSincronizacao(resposta, null)).toBe('confirmar')
    expect(acaoSincronizacao(resposta, '23505')).toBe('confirmar')
    expect(acaoSincronizacao(resposta, 'DL001')).toBe('descartar')
    expect(acaoSincronizacao(resposta, '42501')).toBe('manter')
    expect(acaoSincronizacao(contestacao, 'DL001')).toBe('manter')
    expect(acaoSincronizacao(contestacao, '23505')).toBe('confirmar')
  })
})
