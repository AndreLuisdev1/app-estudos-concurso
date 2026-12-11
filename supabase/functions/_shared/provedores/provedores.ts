import type { EtapaJson } from '../esquemas/validar.ts'

export type Etapa = EtapaJson | 'ocr' | 'embedding'

export const OCR_SEM_TEXTO = '[SEM TEXTO]'

export interface Modelo {
  id: string
  modelo: string
  provedor: string
  familia: string
}

export interface Resultado<T> {
  dados: T
  entrada?: number
  saida?: number
  status: number
}

export class ErroDeCota extends Error {
  constructor(public readonly tentarDepoisEm: Date, public readonly resposta429 = true) {
    super('cota')
  }
}

export class ErroDeProvedor extends Error {
  constructor(public readonly codigo: string, public readonly status: number | null = null, public readonly transitorio = false) {
    super(codigo)
  }
}

export class ErroDeSaidaInvalida extends ErroDeProvedor {
  readonly uso?: Pick<Resultado<unknown>, 'entrada' | 'saida' | 'status'>

  constructor(
    uso?: Pick<Resultado<unknown>, 'entrada' | 'saida' | 'status'>,
    public readonly correcao = 'A saída anterior falhou na validação. Envie somente JSON conforme o esquema.',
  ) {
    super('saida_invalida', uso?.status ?? null)
    if (uso) this.uso = { entrada: uso.entrada, saida: uso.saida, status: uso.status }
  }
}

export class ErroTransitorio extends ErroDeProvedor {
  constructor(codigo: string, status: number | null = null) {
    super(codigo, status, true)
  }
}

export interface Mensagem {
  papel: 'sistema' | 'usuario'
  conteudo: string
  imagemBase64?: { mime: string; dados: string }
}

export interface PedidoJson {
  etapa: EtapaJson
  mensagens: Mensagem[]
  temperatura: number
  maxTokensSaida: number
  sinal: AbortSignal
}

export interface ProvedorLLM {
  readonly id: string
  readonly familia: string
  gerarJson(pedido: PedidoJson): Promise<Resultado<unknown>>
}

export interface ProvedoresIngestao {
  transcrever(modelo: Modelo, imagem: Uint8Array, sinal: AbortSignal): Promise<Resultado<string>>
  embutir(modelo: Modelo, textos: string[], sinal: AbortSignal): Promise<Resultado<number[][]>>
}

export interface ProvedorEmbedding {
  readonly id: string
  readonly dimensoes: 1024
  embutir(textos: string[], sinal: AbortSignal): Promise<Resultado<number[][]>>
}

export interface ProvedoresIA extends ProvedoresIngestao {
  llm(modelo: Modelo): ProvedorLLM
  embedding(modelo: Modelo): ProvedorEmbedding
}
