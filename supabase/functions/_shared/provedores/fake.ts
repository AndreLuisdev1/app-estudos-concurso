import type { Modelo, PedidoJson, ProvedoresIA, Resultado } from './provedores.ts'
import { validarResultado } from './validar-json.ts'

export class FakeAdapter implements ProvedoresIA {
  readonly ocr: (string | Error)[] = []
  readonly embeddings: (number[][] | Error)[] = []
  readonly chamadas: string[] = []
  readonly json: unknown[] = []
  readonly pedidos: PedidoJson[] = []

  llm(modelo: Modelo) {
    return {
      id: modelo.id, familia: modelo.familia,
      gerarJson: async (pedido: PedidoJson) => {
        this.pedidos.push(pedido)
        const resultado = await this.resposta(modelo, this.json, pedido.sinal)
        return validarResultado(pedido.etapa, resultado)
      },
    }
  }

  embedding(modelo: Modelo) {
    return { id: modelo.id, dimensoes: 1024 as const, embutir: (textos: string[], sinal: AbortSignal) => this.embutir(modelo, textos, sinal) }
  }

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
