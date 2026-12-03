import { describe, expect, it, vi } from 'vitest'
import { embaralharAlternativas } from '../../app/lib/embaralhar'

const alternativas = Object.freeze([
  { letra: 'A', texto: 'Resposta fictícia um' },
  { letra: 'B', texto: 'Resposta fictícia dois' },
  { letra: 'C', texto: 'Resposta fictícia três' },
  { letra: 'D', texto: 'Resposta fictícia quatro' },
  { letra: 'E', texto: 'Resposta fictícia cinco' },
])

describe('embaralhamento de alternativas', () => {
  it('preserva os textos, remapeia todas as letras e mantém o gabarito no texto certo', () => {
    const resultado = embaralharAlternativas(alternativas, 'B')!
    expect(resultado.alternativas.map(({ letra }) => letra)).toEqual(['A', 'B', 'C', 'D', 'E'])
    expect(resultado.alternativas.map(({ texto }) => texto).sort()).toEqual(alternativas.map(({ texto }) => texto).sort())
    for (const original of alternativas) {
      expect(resultado.alternativas.find(({ letra }) => letra === resultado.letras[original.letra])?.texto).toBe(original.texto)
    }
    expect(resultado.gabarito).toBe(resultado.letras.B)
    expect(alternativas[1]).toEqual({ letra: 'B', texto: 'Resposta fictícia dois' })
    expect(embaralharAlternativas(alternativas.slice(0, 2), 'A')?.alternativas).toHaveLength(2)
    expect(embaralharAlternativas([...alternativas, { letra: 'F', texto: 'Resposta fictícia seis' }], 'F')?.alternativas).toHaveLength(6)
  })

  it.each(['Todas as anteriores.', 'Nenhuma das alternativas acima.', 'As opções anteriores.', 'A e B.', '(A) ou (C).', 'Alternativas A, B e D.'])(
    'trata referências a outras alternativas em %s',
    (texto) => {
      const resultado = embaralharAlternativas([alternativas[0]!, { letra: 'B', texto }], 'A')
      expect(resultado).toBeNull()
    },
  )

  it.each(['A é uma letra do alfabeto.', 'Vitaminas A e B são diferentes.', 'Uma opção bíblica.'])('aceita letras que fazem parte do conteúdo em %s', (texto) => {
    expect(embaralharAlternativas([alternativas[0]!, { letra: 'B', texto }], 'A')).not.toBeNull()
  })

  it('recusa letras ausentes ou duplicadas e gabarito fora da lista', () => {
    expect(embaralharAlternativas(alternativas, 'F')).toBeNull()
    expect(embaralharAlternativas([alternativas[0]!, alternativas[0]!], 'A')).toBeNull()
    expect(embaralharAlternativas([alternativas[0]!, alternativas[2]!], 'A')).toBeNull()
    expect(embaralharAlternativas([alternativas[0]!], 'A')).toBeNull()
  })

  it('repete o sorteio quando a amostra produziria viés de módulo', () => {
    const sorteio = vi.spyOn(crypto, 'getRandomValues')
      .mockImplementationOnce((valores) => {
        ;(valores as Uint32Array)[0] = 0xFFFFFFFF
        return valores
      })
      .mockImplementation((valores) => {
        ;(valores as Uint32Array)[0] = 0
        return valores
      })
    try {
      expect(embaralharAlternativas(alternativas, 'A')?.gabarito).toBe('E')
      expect(sorteio).toHaveBeenCalledTimes(5)
    }
    finally {
      sorteio.mockRestore()
    }
  })

  it('distribui o gabarito pelas cinco posições em 10 mil amostras (qui-quadrado)', () => {
    const contagens = new Map(alternativas.map(({ letra }) => [letra, 0]))
    const total = 10_000
    for (let i = 0; i < total; i++) {
      const { gabarito } = embaralharAlternativas(alternativas, 'A')!
      contagens.set(gabarito, contagens.get(gabarito)! + 1)
    }
    const esperado = total / alternativas.length
    const quiQuadrado = Array.from(contagens.values()).reduce((soma, n) => soma + (n - esperado) ** 2 / esperado, 0)
    // Quatro graus de liberdade, limiar conservador para evitar falhas aleatórias na CI.
    expect(quiQuadrado).toBeLessThan(37)
  })
})
