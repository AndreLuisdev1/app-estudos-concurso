import type { Modelo, ProvedoresIngestao, Resultado } from './ingestao.ts'

export class FakeAdapter implements ProvedoresIngestao {
  readonly ocr: (string | Error)[] = []
  readonly embeddings: (number[][] | Error)[] = []
  readonly chamadas: string[] = []

  transcrever(modelo: Modelo, _imagem: Uint8Array, sinal: AbortSignal) {
    return this.resposta(modelo, this.ocr, sinal)
  }

  embutir(modelo: Modelo, _textos: string[], sinal: AbortSignal) {
    return this.resposta(modelo, this.embeddings, sinal)
  }

  private async resposta<T>(modelo: Modelo, fila: (T | Error)[], sinal: AbortSignal): Promise<Resultado<T>> {
    sinal.throwIfAborted()
    this.chamadas.push(modelo.id)
    const dados = fila.shift()
    if (dados instanceof Error) throw dados
    if (dados === undefined) throw new Error('Resposta fictícia não programada.')
    return { dados, entrada: 20, saida: 2, status: 200 }
  }
}
