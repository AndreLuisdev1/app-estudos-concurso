import { describe, expect, it } from 'vitest'
import { dataConquista, dataPeriodo, taxaPercentual } from '../../app/lib/apresentacao-desempenho'

describe('apresentação do desempenho', () => {
  it('diferencia zero acertos da ausência de respostas', () => {
    expect(taxaPercentual(null)).toBe('Sem respostas')
    expect(taxaPercentual(0)).toBe('0%')
    expect(taxaPercentual(0.6667)).toBe('66,67%')
  })

  it('apresenta o período como data civil e a conquista no fuso do estudo', () => {
    expect(dataPeriodo('2026-01-01')).toBe('01/01/2026')
    expect(dataConquista('2026-01-01T01:30:00Z', 'America/Sao_Paulo')).toBe('31/12/2025')
  })
})
