export interface Modelo {
  id: string
  modelo: string
  provedor: string
}

export interface Resultado<T> {
  dados: T
  entrada?: number
  saida?: number
  status: number
}

export class ErroDeCota extends Error {
  constructor(public readonly tentarDepoisEm: Date) {
    super('cota')
  }
}

export class ErroDeProvedor extends Error {
  constructor(public readonly codigo: string, public readonly status: number | null = null, public readonly transitorio = false) {
    super(codigo)
  }
}

export interface ProvedoresIngestao {
  transcrever(modelo: Modelo, imagem: Uint8Array, sinal: AbortSignal): Promise<Resultado<string>>
  embutir(modelo: Modelo, textos: string[], sinal: AbortSignal): Promise<Resultado<number[][]>>
}
