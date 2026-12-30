import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { escalaJpeg } from '~/lib/extracao-pdf'

export async function comPdf<T>(bytes: ArrayBuffer, usar: (pdf: PDFDocumentProxy) => T | Promise<T>) {
  const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ])
  GlobalWorkerOptions.workerSrc = worker
  const tarefa = getDocument({ data: new Uint8Array(bytes), stopAtErrors: true })
  try {
    return await usar(await tarefa.promise)
  }
  finally {
    await tarefa.destroy()
  }
}

export async function baixarPdf(url: string, signal?: AbortSignal) {
  const resposta = await fetch(url, { signal })
  if (!resposta.ok) throw new Error('PDF indisponível.')
  return resposta.arrayBuffer()
}

export interface PosicaoNoPdf {
  x: number
  y: number
}

export async function localizarNumerosDeQuestoes(pagina: PDFPageProxy) {
  const posicoes = new Map<number, PosicaoNoPdf>()
  const repetidos = new Set<number>()
  const viewport = pagina.getViewport({ scale: 1 })
  const texto = await pagina.getTextContent().catch(() => null)
  for (const item of texto?.items ?? []) {
    if (!('str' in item)) continue
    const numero = Number(item.str.match(/^\s*(\d{1,3})\.(?:\s|$)/)?.[1])
    if (!numero || repetidos.has(numero)) continue
    if (posicoes.has(numero)) {
      posicoes.delete(numero)
      repetidos.add(numero)
      continue
    }
    const [x, y] = viewport.convertToViewportPoint(item.transform[4]!, item.transform[5]! + item.height / 2)
    posicoes.set(numero, { x: x! / viewport.width * 100, y: y! / viewport.height * 100 })
  }
  return posicoes
}

export async function renderizarJpeg(pagina: PDFPageProxy, sinal?: AbortSignal) {
  const tamanho = pagina.getViewport({ scale: 1 })
  const viewport = pagina.getViewport({ scale: escalaJpeg(tamanho.width, tamanho.height) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(2000, Math.max(1, Math.ceil(viewport.width)))
  canvas.height = Math.min(2000, Math.max(1, Math.ceil(viewport.height)))
  sinal?.throwIfAborted()
  const render = pagina.render({ canvas, viewport })
  const cancelar = () => render.cancel()
  sinal?.addEventListener('abort', cancelar, { once: true })
  try {
    await render.promise
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((jpeg) => {
        if (jpeg) resolve(jpeg)
        else reject(new Error('Não foi possível gerar o JPEG.'))
      }, 'image/jpeg', 0.8)
    })
  }
  finally {
    sinal?.removeEventListener('abort', cancelar)
    canvas.width = canvas.height = 0
  }
}
