export interface PaginaTexto {
  pagina: number
  texto: string
}

export interface FaixaPaginas {
  pagina_inicio: number
  pagina_fim: number
}

export function juntarHifenizacao(texto: string) {
  // O regexp_replace do Postgres consome também as letras dos dois lados da quebra.
  return texto.replace(/([\p{L}\p{Nd}_])-\p{White_Space}*\n\p{White_Space}*([\p{L}\p{Nd}_])/gu, '$1$2')
}

export function normalizarTexto(texto: string | null) {
  return juntarHifenizacao(texto ?? '').toLowerCase()
    .replace(/[“”„]/gu, '"')
    .replace(/[‘’´`]/gu, "'")
    .replace(/[–—]/gu, '-')
    .replace(/\p{White_Space}+/gu, ' ')
    .replace(/^ | $/g, '')
}

export function localizarPaginaCitacao(citacao: string, faixa: FaixaPaginas, paginas: readonly PaginaTexto[]): number | null {
  const literal = normalizarTexto(citacao)
  if (Array.from(literal).length < 20) return null

  const noTrecho = paginas.filter(({ pagina }) => pagina >= faixa.pagina_inicio && pagina <= faixa.pagina_fim)
    .sort((a, b) => a.pagina - b.pagina)

  const porPagina = new Map(paginas.map(({ pagina, texto }) => [pagina, texto]))
  const janela = (pagina: number, faixaBusca?: FaixaPaginas) =>
    normalizarTexto([pagina - 1, pagina, pagina + 1]
      .filter(numero => !faixaBusca || (numero >= faixaBusca.pagina_inicio && numero <= faixaBusca.pagina_fim))
      .map(numero => porPagina.get(numero))
      .filter(texto => texto !== undefined)
      .join('\n'))

  // O banco normaliza as páginas em conjunto, o que pode unir uma palavra quebrada.
  const inteira = noTrecho.find(({ pagina, texto }) =>
    normalizarTexto(texto).includes(literal) && janela(pagina).includes(literal))
  if (inteira) return inteira.pagina

  // A busca fica dentro do trecho; a confirmação usa a mesma janela de verificar_citacao.
  const entrePaginas = noTrecho.find(({ pagina }) =>
    janela(pagina, faixa).includes(literal) && janela(pagina).includes(literal))
  return entrePaginas?.pagina ?? null
}
