import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it, vi } from 'vitest'
import { escalaJpeg, extrairPaginas, lerTextoPagina } from '../../app/lib/extracao-pdf'
import { gerarPdf } from '../fixtures/pdf'

describe('extração de PDF', () => {
  it('lê as quebras e grava blocos de 20 páginas de um PDF com texto', async () => {
    const tarefa = getDocument({ data: gerarPdf(Array.from({ length: 21 }, () => 'texto')), useSystemFonts: true })
    const salvar = vi.fn()
    const enviarImagem = vi.fn()
    const progresso = vi.fn()
    try {
      await extrairPaginas(await tarefa.promise, new Set(), { salvar, enviarImagem, progresso }, new AbortController().signal)
      expect(salvar.mock.calls.map(([paginas]) => paginas.length)).toEqual([20, 1])
      expect(salvar.mock.calls[0]![0][0]).toEqual({
        pagina: 1, texto: 'Primeira linha de um PDF ficticio.\nSegunda linha.', precisa_ocr: false,
      })
      expect(salvar.mock.calls[1]![0][0].pagina).toBe(21)
      expect(enviarImagem).not.toHaveBeenCalled()
      expect(progresso.mock.calls).toEqual([[0, 21], [20, 21], [21, 21]])
    }
    finally {
      await tarefa.destroy()
    }
  })

  it('retoma um PDF de imagens e só salva a página após o envio do JPEG', async () => {
    const tarefa = getDocument({ data: gerarPdf(['imagem', 'imagem']) })
    const salvar = vi.fn()
    const enviarImagem = vi.fn().mockRejectedValueOnce(new Error('Envio interrompido'))
    const progresso = vi.fn()
    const acoes = { salvar, enviarImagem, progresso }
    const sinal = new AbortController().signal
    try {
      const pdf = await tarefa.promise
      await expect(extrairPaginas(pdf, new Set([1]), acoes, sinal)).rejects.toThrow('Envio interrompido')
      expect(salvar).not.toHaveBeenCalled()
      await extrairPaginas(pdf, new Set([1]), acoes, sinal)
      expect(enviarImagem.mock.calls.map(([pagina]) => pagina.pageNumber)).toEqual([2, 2])
      expect(salvar).toHaveBeenCalledExactlyOnceWith([{ pagina: 2, texto: '', precisa_ocr: true }], 2)
      expect(progresso.mock.calls).toEqual([[1, 2], [1, 2], [2, 2]])

      salvar.mockClear()
      await extrairPaginas(pdf, new Set([1, 2]), acoes, sinal)
      expect(salvar).not.toHaveBeenCalled()
      expect(progresso).toHaveBeenLastCalledWith(2, 2)

      const cancelamento = new AbortController()
      cancelamento.abort()
      await expect(extrairPaginas(pdf, new Set(), acoes, cancelamento.signal)).rejects.toHaveProperty('name', 'AbortError')
    }
    finally {
      await tarefa.destroy()
    }
  })

  it('conta somente letras e números e respeita o limite na escala do JPEG', () => {
    expect(lerTextoPagina([{ str: 'á'.repeat(29) + ' !', hasEOL: true }, { type: 'beginMarkedContent' }]).precisa_ocr).toBe(true)
    expect(lerTextoPagina([{ str: 'á'.repeat(29), hasEOL: false }, { str: '9', hasEOL: false }]))
      .toEqual({ texto: 'á'.repeat(29) + '9', precisa_ocr: false })
    expect(escalaJpeg(300, 500)).toBe(2)
    expect(escalaJpeg(1500, 1000)).toBeCloseTo(4 / 3)
  })

  it('remove NUL e corrige substitutos Unicode isolados sem alterar caracteres válidos', () => {
    const texto = 'Texto fictício de uma página com ação, 📄 e número 1.'
    expect(lerTextoPagina([{ str: `\0${texto}\uD800`, hasEOL: false }]))
      .toEqual({ texto: `${texto}\uFFFD`, precisa_ocr: false })
  })
})
