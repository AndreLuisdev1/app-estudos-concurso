interface Alternativa {
  letra: string
  texto: string
}

const LETRAS = 'ABCDEF'
const referenciasRelativas = /\b(?:(?:todas|nenhuma|ambas)\s+(?:d?as\s+)?(?:(?:alternativas|op[cç][oõ]es)\s+)?|(?:alternativas|op[cç][oõ]es)\s+)(?:anteriores|seguintes|acima|abaixo)\b/iu
const referenciasRotuladas = /\b(?:alternativas?|op[cç](?:[aã]o|[oõ]es)|letras?)\s+["“(]?[a-f](?:["”)])?(?![\p{L}\p{N}_])|\([a-f]\)\s*(?:,|e|ou)\s*\([a-f]\)/iu
const combinacaoDeLetras = /^(?:apenas\s+|somente\s+)?\(?[a-f]\)?(?:\s*(?:,|\be\b|\bou\b)\s*\(?[a-f]\)?)+[.!]?$/iu

export function embaralharAlternativas(alternativas: readonly Alternativa[], gabarito: string) {
  const letrasValidas = LETRAS.slice(0, alternativas.length).split('')
  const originais = new Set(alternativas.map(({ letra }) => letra))
  if (alternativas.length < 2 || alternativas.length > LETRAS.length
    || !originais.has(gabarito) || !letrasValidas.every(letra => originais.has(letra))) return null
  if (alternativas.some(({ texto }) => {
    const frase = texto.trim()
    return referenciasRelativas.test(frase) || referenciasRotuladas.test(frase) || combinacaoDeLetras.test(frase)
  })) return null

  const ordem = [...alternativas]
  const valor = new Uint32Array(1)
  for (let i = ordem.length - 1; i > 0; i--) {
    const tamanho = i + 1
    const limite = Math.floor(2 ** 32 / tamanho) * tamanho
    // Rejeita a sobra para que todas as posições tenham a mesma probabilidade.
    do {
      crypto.getRandomValues(valor)
    } while (valor[0]! >= limite)
    const sorteado = valor[0]! % tamanho
    const atual = ordem[i]!
    ordem[i] = ordem[sorteado]!
    ordem[sorteado] = atual
  }

  const letras = Object.fromEntries(ordem.map(({ letra }, i) => [letra, letrasValidas[i]!]))
  return {
    alternativas: ordem.map(({ texto }, i) => ({ letra: letrasValidas[i]!, texto })),
    gabarito: letras[gabarito]!,
    letras,
  }
}
