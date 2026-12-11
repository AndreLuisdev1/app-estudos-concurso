import { describe, expect, it } from 'vitest'
import { LIMITE_PDF, espacamentoMaterial, hashPdf, validarPdf, validarMaterial, lerGabarito } from '../../app/lib/material'

describe('PDF do material', () => {
  it('separa títulos numerados sem alterar referências ou valores no meio da linha', () => {
    const texto = '5.1 Identificação\r\nConsulte 5.2 e use pH 7.4.\r\n  5.2 Conferência\n\n5.2.1. Etapa'
    expect(espacamentoMaterial(texto)).toBe('5.1 Identificação\r\nConsulte 5.2 e use pH 7.4.\n\n5.2 Conferência\n\n5.2.1. Etapa')
  })

  it('calcula SHA-256 com WebCrypto', async () => {
    expect(await hashPdf(new TextEncoder().encode('abc').buffer))
      .toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('confere o tamanho e o cabeçalho sem depender do nome', async () => {
    expect(await validarPdf(new Blob(['%PDF-1.4\n']))).toBeNull()
    expect(await validarPdf(new Blob())).toMatch(/arquivo vazio/i)
    expect(await validarPdf(new Blob(['texto'], { type: 'application/pdf' }))).toMatch(/PDF válido/)
    const grande = { size: LIMITE_PDF + 1, slice: () => { throw new Error('Não deve ler') } }
    expect(await validarPdf(grande)).toMatch(/50 MB/)
  })
})

describe('metadados', () => {
  it('normaliza título e campos opcionais', () => {
    const valores = { tipo: 'livro', titulo: '  Manual fictício  ', ano: '', autores: '', edicao: ' ', descricao: '', banca: '', estilo_referencia: false }
    expect(validarMaterial(valores)).toEqual({
      dados: { ...valores, titulo: 'Manual fictício', ano: null, autores: null, edicao: null, descricao: null, banca: null },
    })
    expect(validarMaterial({ ...valores, ano: '2020' })).toMatchObject({ dados: { ano: 2020 } })
    expect(validarMaterial({ ...valores, tipo: 'zip' })).toHaveProperty('erro')
    expect(validarMaterial({ ...valores, titulo: '  ' })).toHaveProperty('erro')
    for (const ano of ['1899', '2101', '2000.5', 'x']) expect(validarMaterial({ ...valores, ano })).toHaveProperty('erro')
  })

  it('aceita respostas por código e rejeita entradas ambíguas', () => {
    expect(lerGabarito('1-a 2-C\n3-x')).toEqual({ dados: { 1: 'A', 2: 'C', 3: 'X' } })
    expect(lerGabarito('  ')).toEqual({ dados: null })
    expect(lerGabarito('1-A 1-B')).toHaveProperty('erro')
    expect(lerGabarito('2-Z')).toHaveProperty('erro')
  })
})
