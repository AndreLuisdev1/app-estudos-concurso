import { describe, expect, it } from 'vitest'
import { fatiarMaterial } from '../../app/lib/fatiamento'

describe('fatiamento de material', () => {
  it('prefere o fim do parágrafo e, sem parágrafo, o fim da frase', () => {
    const paragrafo = 'Trecho de estudo. '.repeat(60).trim()
    const bloco = 'Texto inicial '.repeat(75) + 'encerra uma frase.'
    const restante = 'O estudo continua. '.repeat(135).trim()
    const fatiar = (texto: string) => fatiarMaterial([{ pagina: 1, texto }], 'livro')[0]!.texto.trimEnd()
    expect(fatiar(paragrafo + '\n\n' + restante)).toBe(paragrafo)
    expect(fatiar(bloco + ' ' + 'texto '.repeat(320))).toBe(bloco)
  })

  it('preserva toda a sequência e repete 50 tokens em entradas de vários tamanhos', () => {
    for (const tamanho of [1, 199, 1400, 1401, 1601, 2799, 4000, 11_000]) {
      const texto = Array.from({ length: tamanho }, (_, i) => String.fromCharCode(97 + (i % 26))).join('')
      const trechos = fatiarMaterial([{ pagina: 3, texto }], 'livro')
      const reconstruido = trechos.map((trecho, i) => i === 0 ? trecho.texto : trecho.texto.slice(200)).join('')
      expect(reconstruido).toBe(texto)
      for (const [i, trecho] of trechos.entries()) {
        expect(trecho).toMatchObject({ ordem: i, pagina_inicio: 3, pagina_fim: 3, tokens_aprox: Math.ceil(trecho.texto.length / 4) })
        expect(trecho.texto.length).toBeLessThanOrEqual(1400)
        if (i > 0) expect(trecho.texto.slice(0, 200)).toBe(trechos[i - 1]!.texto.slice(-200))
      }
    }
  })

  it('registra as páginas tocadas inclusive quando o trecho repete texto da anterior', () => {
    const trechos = fatiarMaterial([
      { pagina: 8, texto: 'c'.repeat(500) },
      { pagina: 2, texto: 'a'.repeat(1210) },
      { pagina: 4, texto: 'b'.repeat(100) },
      { pagina: 5, texto: '' },
    ], 'apostila')
    expect(trechos.map(({ pagina_inicio, pagina_fim }) => [pagina_inicio, pagina_fim])).toEqual([[2, 4], [2, 8]])
    expect(fatiarMaterial([{ pagina: 1, texto: '  \n' }], 'outro')).toEqual([])
  })

  it('remove apenas linhas de margem presentes em mais da metade das páginas', () => {
    const entradas = [
      { pagina: 1, texto: '\nCaderno fictício\r\npreve-\r\nnir faz parte do corpo.\r\nSessão A\r\n' },
      { pagina: 2, texto: 'Caderno fictício\nA expressão Caderno fictício aparece no corpo.\nSessão A' },
      { pagina: 3, texto: 'Caderno fictício\nUm trecho termina em trans-\nMargem comum' },
      { pagina: 4, texto: 'formação completa.\nMargem comum' },
    ]
    const [trecho] = fatiarMaterial(entradas, 'livro')
    expect(trecho?.texto.match(/Caderno fictício/g)).toHaveLength(1)
    expect(trecho?.texto).toContain('prevenir faz parte do corpo.')
    expect(trecho?.texto.match(/Sessão A/g)).toHaveLength(2)
    expect(trecho?.texto.match(/Margem comum/g)).toHaveLength(2)
    expect(fatiarMaterial([{ pagina: 1, texto: 'Abertura\nCorpo\nFecho' }], 'livro')[0]?.texto).toBe('Abertura\nCorpo\nFecho')
    expect(fatiarMaterial([{ pagina: 1, texto: 'trans-' }, { pagina: 2, texto: 'formação' }], 'livro')[0]).toMatchObject({
      texto: 'transformação', pagina_inicio: 1, pagina_fim: 2,
    })
  })

  it('mantém uma questão inteira por trecho, incluindo a que cruza páginas', () => {
    const trechos = fatiarMaterial([
      { pagina: 1, texto: 'Instruções fictícias.\nQUESTÃO  1 – Enunciado\nA) opção fictícia' },
      { pagina: 2, texto: 'B) opção longa ' + 'x'.repeat(1500) + '\n  2) Outro enunciado\nA) alternativa\n3- Último enunciado.' },
    ], 'prova_anterior')
    expect(trechos.map(trecho => trecho.texto.split('\n')[0])).toEqual([
      'Instruções fictícias.', 'QUESTÃO  1 – Enunciado', '2) Outro enunciado', '3- Último enunciado.',
    ])
    expect(trechos[1]).toMatchObject({ pagina_inicio: 1, pagina_fim: 2 })
    expect(trechos[1]?.texto).toContain('x'.repeat(1500))
    expect(trechos[2]).toMatchObject({ pagina_inicio: 2, pagina_fim: 2 })
    expect(fatiarMaterial([{ pagina: 7, texto: 'Sem numeração.' }], 'prova_anterior')[0]?.texto).toBe('Sem numeração.')
  })

  it('não separa pares substitutos de caracteres suplementares', () => {
    const texto = 'a'.repeat(1399) + '📚' + 'b'.repeat(500)
    const trechos = fatiarMaterial([{ pagina: 1, texto }], 'livro')
    expect(trechos.every(trecho => trecho.texto.isWellFormed())).toBe(true)
    expect(trechos[1]?.texto).toContain('📚')
  })

  it('junta a palavra de uma questão partida mesmo quando outra começa na página seguinte', () => {
    const trechos = fatiarMaterial([
      { pagina: 8, texto: '1. É possível preve-' },
      { pagina: 9, texto: 'nir o erro.\n2. Outra questão fictícia.' },
    ], 'prova_anterior')
    expect(trechos[0]).toMatchObject({ texto: '1. É possível prevenir o erro.', pagina_inicio: 8, pagina_fim: 9 })
    expect(trechos[1]?.texto).toBe('2. Outra questão fictícia.')
    expect(fatiarMaterial([
      { pagina: 8, texto: '1. Enunciado –' },
      { pagina: 9, texto: '2. Outro enunciado' },
    ], 'prova_anterior')).toHaveLength(2)
  })
})
