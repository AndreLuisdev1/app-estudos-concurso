export interface AssuntoEdital {
  codigo: string
  nome: string
  descricao?: string | null
  peso?: number | null
  filhos?: AssuntoEdital[]
}

type ResultadoEdital = { assuntos: AssuntoEdital[], prova?: Record<string, unknown> } | { erro: string }

function objeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
}

export function validarAssuntos(valor: unknown): ResultadoEdital {
  if (!Array.isArray(valor) || valor.length === 0) {
    return { erro: 'O edital precisa de pelo menos um assunto.' }
  }

  const codigos = new Set<string>()

  function lerLista(lista: unknown[], pai?: string): AssuntoEdital[] {
    return lista.map((item: unknown) => {
      if (!objeto(item) || typeof item.codigo !== 'string' || typeof item.nome !== 'string' || !item.nome.trim()) {
        throw new Error('Todo assunto precisa de código e nome.')
      }

      const { codigo, nome, descricao, peso, filhos } = item
      if (!/^[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)*$/.test(codigo)) {
        throw new Error(`O código ${codigo} deve conter letras ou números separados por pontos.`)
      }
      if (codigos.has(codigo)) throw new Error(`O código ${codigo} aparece mais de uma vez.`)
      if (pai && !codigo.startsWith(`${pai}.`)) throw new Error(`O código ${codigo} deve começar com ${pai}.`)
      codigos.add(codigo)

      const assunto: AssuntoEdital = { codigo, nome: nome.trim() }
      if (descricao !== undefined) {
        if (descricao !== null && typeof descricao !== 'string') throw new Error(`A descrição de ${codigo} deve ser um texto.`)
        assunto.descricao = descricao
      }
      if (peso === null || peso === '') {
        assunto.peso = null
      }
      else if (peso !== undefined) {
        const numero = typeof peso === 'number' || (typeof peso === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(peso.trim()))
          ? Number(peso)
          : Number.NaN
        const centesimos = Math.round((numero + Number.EPSILON) * 100)
        if (!Number.isFinite(numero) || centesimos < 1 || centesimos > 999999) {
          throw new Error(`O peso de ${codigo} deve ser maior que zero e ter até quatro algarismos inteiros.`)
        }
        assunto.peso = numero
      }
      if (filhos !== undefined) {
        if (!Array.isArray(filhos)) throw new Error(`Os filhos de ${codigo} devem estar em uma lista.`)
        assunto.filhos = lerLista(filhos, codigo)
      }
      return assunto
    })
  }

  try {
    return { assuntos: lerLista(valor) }
  }
  catch (falha) {
    return { erro: falha instanceof Error ? falha.message : 'Não foi possível validar o edital.' }
  }
}

export function lerEdital(texto: string): ResultadoEdital {
  let valor: unknown
  try {
    valor = JSON.parse(texto)
  }
  catch {
    return { erro: 'O texto não é um JSON válido.' }
  }

  const resultado = validarAssuntos(objeto(valor) ? valor.assuntos : valor)
  if ('erro' in resultado || !objeto(valor) || !objeto(valor.prova)) return resultado

  return { ...resultado, prova: valor.prova }
}
