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
