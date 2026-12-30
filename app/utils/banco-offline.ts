import type { Dia } from '~/composables/useEstadoApp'
import type { EventoOffline, ModoRespostaOffline } from '~/lib/fila-offline'
import type { PosicaoNoPdf } from '~/utils/pdf'

export interface QuestaoOffline {
  id: string
  enunciado: string
  alternativas: { letra: string, texto: string }[]
  gabarito: string
  justificativa: string
  citacoes: { material: string | null, pagina: number | null, citacao: string }[]
  modo?: ModoRespostaOffline
  caderno?: { numero: number, pagina: number, imagemSalva: Blob, posicaoSalva?: PosicaoNoPdf }
}

export interface DadosOffline {
  questoes: QuestaoOffline[]
  dia: Dia | null
  fila: EventoOffline[]
  descartadas: number
}

export const chaveContaOffline = 'estudos-conta-offline'

export function contaOffline() {
  try { return localStorage.getItem(chaveContaOffline) }
  catch { return null }
}

export function definirContaOffline(id: string | null) {
  try {
    if (contaOffline() === id) return
    if (id) localStorage.setItem(chaveContaOffline, id)
    else localStorage.removeItem(chaveContaOffline)
    window.dispatchEvent(new Event(chaveContaOffline))
  }
  catch { /* O app online continua disponível com o armazenamento bloqueado. */ }
}

export async function dadosOffline(id: string, alterar?: (dados: DadosOffline) => void): Promise<DadosOffline | null> {
  const banco = await new Promise<IDBDatabase>((resolve, reject) => {
    const pedido = indexedDB.open('estudos-offline', 1)
    pedido.onupgradeneeded = () => pedido.result.createObjectStore('contas')
    pedido.onsuccess = () => resolve(pedido.result)
    pedido.onerror = () => reject(pedido.error)
  })
  try {
    return await new Promise((resolve, reject) => {
      const transacao = banco.transaction('contas', alterar ? 'readwrite' : 'readonly')
      const contas = transacao.objectStore('contas')
      const pedido = contas.get(id)
      let dados: DadosOffline | null = null
      transacao.oncomplete = () => resolve(dados)
      transacao.onabort = () => reject(transacao.error ?? new Error('Não foi possível salvar no dispositivo.'))
      pedido.onsuccess = () => {
        dados = pedido.result ?? null
        if (!alterar) return
        dados ??= { questoes: [], dia: null, fila: [], descartadas: 0 }
        alterar(dados)
        contas.put(dados, id)
      }
    })
  }
  finally { banco.close() }
}
