export const LIMITE_PDF = 50 * 1024 * 1024
export const COTA_STORAGE_FREE = 1_000_000_000

export function espacamentoMaterial(texto: string) {
  // Os cabeçalhos numerados do PDF já começam em uma nova linha.
  return texto.replace(/([^\r\n])(?:\r?\n[ \t]*)+(?=\d+(?:\.\d+)+\.?(?:[ \t]|\r?$))/gm, '$1\n\n')
}

export const tiposMaterial = {
  prova_anterior: 'Prova anterior',
  gabarito_oficial: 'Gabarito oficial',
  livro: 'Livro',
  apostila: 'Apostila',
  legislacao: 'Legislação',
  edital: 'Edital',
  outro: 'Outro',
} as const

export const estadosMaterial = {
  enviado: 'Enviado',
  extraindo: 'Extraindo páginas',
  ocr_pendente: 'Aguardando OCR',
  fatiamento_pendente: 'Aguardando fatiamento',
  embeddings_pendentes: 'Aguardando embeddings',
  pronto: 'Pronto',
  erro: 'Erro de ingestão',
} as const

export interface CamposMaterial {
  tipo: string
  titulo: string
  autores: string
  edicao: string
  ano: number | string
  descricao: string
  banca: string
  estilo_referencia: boolean
}

export async function validarPdf(arquivo: Pick<Blob, 'size' | 'slice'>) {
  if (arquivo.size === 0) return 'Arquivo vazio. Selecione outro PDF.'
  if (arquivo.size > LIMITE_PDF) return 'O PDF deve ter até 50 MB.'

  const cabecalho = new TextDecoder().decode(await arquivo.slice(0, 1024).arrayBuffer())
  return /%PDF-\d\.\d/.test(cabecalho) ? null : 'Selecione um PDF válido.'
}

export async function hashPdf(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function validarMaterial(valores: CamposMaterial) {
  const titulo = valores.titulo.trim()
  if (!titulo) return { erro: 'Informe o título do material.' } as const
  if (!Object.hasOwn(tiposMaterial, valores.tipo)) return { erro: 'Selecione um tipo de material válido.' } as const

  const ano = valores.ano === '' ? null : Number(valores.ano)
  if (ano !== null && (!Number.isInteger(ano) || ano < 1900 || ano > 2100)) {
    return { erro: 'Informe um ano entre 1900 e 2100.' } as const
  }

  return { dados: {
    tipo: valores.tipo as keyof typeof tiposMaterial,
    titulo,
    ano,
    autores: valores.autores.trim() || null,
    edicao: valores.edicao.trim() || null,
    descricao: valores.descricao.trim() || null,
    banca: valores.banca.trim() || null,
    estilo_referencia: valores.estilo_referencia,
  } } as const
}

export function lerGabarito(texto: string) {
  if (!texto.trim()) return { dados: null } as const
  const respostas: Record<string, string> = {}
  for (const item of texto.trim().split(/\s+/)) {
    const resultado = /^([0-9]+(?:\.[0-9]+)*)-([A-FX])$/i.exec(item)
    if (!resultado) return { erro: 'Use pares como 1-A 2-C 3-X. X indica questão anulada.' } as const
    const [, numero, resposta] = resultado
    if (!numero || !resposta || Object.hasOwn(respostas, numero)) return { erro: 'Há um código repetido no gabarito.' } as const
    respostas[numero] = resposta.toUpperCase()
  }
  return { dados: respostas } as const
}

export type DadosMaterial = NonNullable<ReturnType<typeof validarMaterial>['dados']> & {
  gabarito_oficial?: Record<string, string> | null
}

export interface Material extends DadosMaterial {
  id: string
  prova_id: string
  status: keyof typeof estadosMaterial
  erro: string | null
  storage_path: string | null
  tamanho_bytes: number | null
  total_paginas: number | null
  materiais_assuntos: { assunto_id: string }[]
}
