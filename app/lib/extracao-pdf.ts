import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

type ItemTexto = Awaited<ReturnType<PDFPageProxy['getTextContent']>>['items'][number]

export interface PaginaExtraida {
  pagina: number
  texto: string
  precisa_ocr: boolean
}

export function lerTextoPagina(itens: ItemTexto[]): Omit<PaginaExtraida, 'pagina'> {
  // O PostgreSQL rejeita NUL e substitutos Unicode sem par ao decodificar JSON.
  const texto = itens.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')
    .join('').replaceAll('\0', '').toWellFormed().trim()
  const caracteresUteis = texto.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  return { texto, precisa_ocr: caracteresUteis < 30 }
}

export function escalaJpeg(largura: number, altura: number) {
  return Math.min(2, 2000 / Math.max(largura, altura))
}

export async function extrairPaginas(
  pdf: PDFDocumentProxy,
  salvas: ReadonlySet<number>,
  acoes: {
    salvar: (paginas: PaginaExtraida[], total: number) => Promise<unknown>
    enviarImagem: (pagina: PDFPageProxy) => Promise<unknown>
    progresso: (salvas: number, total: number) => void
  },
  sinal: AbortSignal,
) {
  const total = pdf.numPages
  let gravadas = salvas.size
  let bloco: PaginaExtraida[] = []

  async function gravarBloco() {
    sinal.throwIfAborted()
    await acoes.salvar(bloco, total)
    gravadas += bloco.length
    bloco = []
    acoes.progresso(gravadas, total)
  }

  acoes.progresso(gravadas, total)
  for (let numero = 1; numero <= total; numero++) {
    sinal.throwIfAborted()
    if (salvas.has(numero)) continue

    const pagina = await pdf.getPage(numero)
    try {
      const { items } = await pagina.getTextContent()
      const conteudo = lerTextoPagina(items)
      sinal.throwIfAborted()
      if (conteudo.precisa_ocr) await acoes.enviarImagem(pagina)
      bloco.push({ pagina: numero, ...conteudo })
    }
    finally {
      pagina.cleanup()
    }
    if (bloco.length === 20) await gravarBloco()
  }
  if (bloco.length) await gravarBloco()
}
