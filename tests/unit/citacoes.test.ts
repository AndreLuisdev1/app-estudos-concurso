import { describe, expect, it } from 'vitest'
import { localizarPaginaCitacao, normalizarTexto } from '../../app/lib/citacoes'

describe('normalização de citações', () => {
  // Mesmos dados usados no pgTAP 02 para hifenização, alternativas e enunciados duplicados.
  it.each([
    ['preve-\nnir “infecções”  já', 'prevenir "infecções" já'],
    ['A ', 'a'],
    ['  ENUNCIADO   válido UM ', 'enunciado válido um'],
    [null, ''],
    ['“A” „B‘C’´D`–E—\u00a0F', `"a" "b'c''d'-e- f`],
    ['  A\r\nB\tC\u0085D\u2007E\u202fF  ', 'a b c d e f'],
    ['a-\nb-\nc; Á- \r\n  gua; 2-3; base-  teste', 'ab- c; água; 2-3; base- teste'],
    ['İΣ ΟΣ É É\uFEFFX', 'i\u0307ς ος é é\uFEFFx'],
    ['²-\nA Ⅳ-\nB _-\nA', '²- a ⅳ- b _a'],
  ])('normaliza %j para o mesmo resultado do SQL', (entrada, esperado) => {
    expect(normalizarTexto(entrada)).toBe(esperado)
  })
})

describe('localização de citações', () => {
  const paginas = [
    { pagina: 10, texto: 'Começo da passagem preve-' },
    { pagina: 11, texto: 'nir danos e “evitar falhas”.' },
    { pagina: 12, texto: 'Continuação da mesma ideia.' },
    { pagina: 15, texto: 'Referência fictícia repetida.' },
    { pagina: 13, texto: 'Referência fictícia repetida.' },
  ]

  it('procura nas páginas do trecho e devolve a primeira ocorrência literal inteira', () => {
    expect(localizarPaginaCitacao('REFERÊNCIA fictícia repetida.', { pagina_inicio: 10, pagina_fim: 15 }, paginas)).toBe(13)
    expect(localizarPaginaCitacao('Referência fictícia repetida.', { pagina_inicio: 10, pagina_fim: 12 }, paginas)).toBeNull()
    expect(localizarPaginaCitacao('prevenir acidentes novos.', { pagina_inicio: 10, pagina_fim: 12 }, paginas)).toBeNull()
    expect(localizarPaginaCitacao(' evitar falhas ', { pagina_inicio: 11, pagina_fim: 11 }, paginas)).toBeNull()
  })

  it('localiza citações entre páginas com a mesma janela de verificação do banco', () => {
    expect(localizarPaginaCitacao('passagem prevenir danos e "evitar falhas"', { pagina_inicio: 10, pagina_fim: 11 }, paginas)).toBe(10)
    expect(localizarPaginaCitacao('passagem prevenir danos e "evitar falhas". Continuação da mesma ideia', { pagina_inicio: 10, pagina_fim: 12 }, paginas)).toBe(11)
    expect(localizarPaginaCitacao('passagem prevenir danos e "evitar falhas"', { pagina_inicio: 11, pagina_fim: 12 }, paginas)).toBeNull()
  })

  it('mede o mínimo em caracteres Unicode, como o length do SQL', () => {
    const trecho = { pagina_inicio: 1, pagina_fim: 1 }
    const citacao = '📚'.repeat(20)
    const fonte = [{ pagina: 1, texto: citacao }]
    expect(localizarPaginaCitacao('📚'.repeat(19), trecho, fonte)).toBeNull()
    expect(localizarPaginaCitacao(citacao, trecho, fonte)).toBe(1)
  })

  it('recusa uma citação interrompida no hífen que o banco junta à página seguinte', () => {
    expect(localizarPaginaCitacao('Começo da passagem preve-', { pagina_inicio: 10, pagina_fim: 10 }, paginas)).toBeNull()
    expect(localizarPaginaCitacao('passagem prevenir danos', { pagina_inicio: 10, pagina_fim: 10 }, paginas)).toBeNull()
  })
})
