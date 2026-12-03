import { juntarHifenizacao, type FaixaPaginas, type PaginaTexto } from './citacoes.ts'

const ALVO = 350 * 4
const SOBREPOSICAO = 50 * 4
const inicioQuestao = /^\s*(?:QUESTÃO\s*)?\d{1,3}\s*[.)\-–]/iu

export interface TrechoMaterial extends FaixaPaginas {
  ordem: number
  texto: string
  tokens_aprox: number
}

function contarMargem(contagem: Map<string, number>, linha: string) {
  contagem.set(linha, (contagem.get(linha) ?? 0) + 1)
}

function prepararDocumento(paginas: readonly PaginaTexto[], provaAnterior: boolean) {
  const cabecalhos = new Map<string, number>()
  const rodapes = new Map<string, number>()
  const ordenadas = [...paginas].sort((a, b) => a.pagina - b.pagina)
  const linhasPorPagina = ordenadas.map(({ pagina, texto }) => ({
    pagina,
    linhas: texto.trim().split(/\r\n?|\n/u),
  }))

  for (const { linhas } of linhasPorPagina) {
    if (linhas.length < 2) continue
    contarMargem(cabecalhos, linhas[0]!.trim())
    contarMargem(rodapes, linhas.at(-1)!.trim())
  }

  const limites: { inicio: number, pagina: number }[] = []
  let texto = ''
  for (const { pagina, linhas } of linhasPorPagina) {
    const repetida = (contagem: Map<string, number>, linha: string) =>
      (contagem.get(linha.trim()) ?? 0) >= Math.max(2, Math.floor(paginas.length / 2) + 1)

    const removerPrimeira = linhas.length > 1 && repetida(cabecalhos, linhas[0]!)
    const removerUltima = linhas.length > 1 && repetida(rodapes, linhas.at(-1)!)
    const conteudo = juntarHifenizacao(linhas.slice(Number(removerPrimeira), linhas.length - Number(removerUltima)).join('\n').trim())
    if (!conteudo) continue

    if (texto) {
      const anterior = texto.slice(-3)
      const proxima = conteudo.slice(0, 2)
      const fronteira = anterior + '\n' + proxima
      const continuaPalavra = juntarHifenizacao(fronteira) !== fronteira
      if (continuaPalavra && !(provaAnterior && inicioQuestao.test(conteudo))) texto = texto.slice(0, -1)
      else texto += '\n'
    }
    limites.push({ inicio: texto.length, pagina })
    texto += conteudo
  }
  return { texto, limites }
}

function limiteAntesDoPar(texto: string, posicao: number) {
  const codigo = texto.charCodeAt(posicao)
  return codigo >= 0xDC00 && codigo <= 0xDFFF ? posicao - 1 : posicao
}

function ultimoCorte(janela: string, separador: RegExp, minimo: number) {
  let corte = 0
  for (const ocorrencia of janela.matchAll(separador)) {
    const fim = ocorrencia.index + ocorrencia[0].length
    if (fim >= minimo) corte = fim
  }
  return corte
}

export function fatiarMaterial(paginas: readonly PaginaTexto[], tipo: string): TrechoMaterial[] {
  const provaAnterior = tipo === 'prova_anterior'
  const { texto, limites } = prepararDocumento(paginas, provaAnterior)
  const trechos: TrechoMaterial[] = []

  function paginaEm(posicao: number) {
    let inicio = 0
    let fim = limites.length
    while (fim - inicio > 1) {
      const meio = Math.floor((inicio + fim) / 2)
      if (limites[meio]!.inicio <= posicao) inicio = meio
      else fim = meio
    }
    return limites[inicio]!.pagina
  }

  function emitir(inicio: number, fim: number, preservarEspacos: boolean) {
    const original = texto.slice(inicio, fim)
    const conteudo = original.trim()
    if (!conteudo) return

    const trecho = preservarEspacos ? original : conteudo
    trechos.push({
      ordem: trechos.length,
      texto: trecho,
      pagina_inicio: paginaEm(fim - original.trimStart().length),
      pagina_fim: paginaEm(inicio + original.trimEnd().length - 1),
      tokens_aprox: Math.ceil(Array.from(trecho).length / 4),
    })
  }

  function fatiar(inicio: number, fim: number) {
    let cursor = inicio
    while (fim - cursor > ALVO) {
      const janela = texto.slice(cursor, cursor + ALVO)
      // Um corte estrutural distante demais deixaria o trecho abaixo de metade do alvo.
      const tamanho = ultimoCorte(janela, /\n[^\S\n]*\n[^\S\n]*/gu, ALVO / 2)
        || ultimoCorte(janela, /[.!?]["'”’»\])]*\s+/gu, ALVO / 2)
        || ultimoCorte(janela, /\s+/gu, ALVO / 2)
        || ALVO
      const corte = limiteAntesDoPar(texto, cursor + tamanho)
      emitir(cursor, corte, true)
      cursor = limiteAntesDoPar(texto, corte - SOBREPOSICAO)
    }
    emitir(cursor, fim, true)
  }

  if (provaAnterior) {
    const marcadores = Array.from(texto.matchAll(new RegExp(inicioQuestao.source, 'gimu')), resultado => resultado.index)
    if (marcadores.length) {
      fatiar(0, marcadores[0]!)
      for (const [i, inicio] of marcadores.entries()) emitir(inicio, marcadores[i + 1] ?? texto.length, false)
      return trechos
    }
  }
  fatiar(0, texto.length)
  return trechos
}
