export function gerarPdf(paginas: ('texto' | 'imagem')[], numeroNaImagem?: number) {
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 7 >>\nstream\n224488>\nendstream',
  ]
  const referencias = []
  for (const tipo of paginas) {
    const id = objetos.length + 1
    referencias.push(`${id} 0 R`)
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1500 1000] /Resources << /Font << /F1 3 0 R >> /XObject << /Im1 4 0 R >> >> /Contents ${id + 1} 0 R >>`)
    const conteudo = tipo === 'texto'
      ? 'BT /F1 18 Tf 40 940 Td (Primeira linha de um PDF ficticio.) Tj 0 -24 Td (Segunda linha.) Tj ET'
      : `q 1500 0 0 1000 0 0 cm /Im1 Do Q${numeroNaImagem ? `\nBT /F1 18 Tf 40 940 Td (${numeroNaImagem}.) Tj ET` : ''}`
    objetos.push(`<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`)
  }
  objetos[1] = `<< /Type /Pages /Kids [${referencias.join(' ')}] /Count ${referencias.length} >>`

  let pdf = '%PDF-1.4\n'
  const posicoes = objetos.map((objeto, indice) => {
    const posicao = pdf.length
    pdf += `${indice + 1} 0 obj\n${objeto}\nendobj\n`
    return `${String(posicao).padStart(10, '0')} 00000 n \n`
  })
  const inicioXref = pdf.length
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.join('')}`
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicioXref}\n%%EOF\n`
  return new TextEncoder().encode(pdf)
}
