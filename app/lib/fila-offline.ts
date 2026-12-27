export type ModoRespostaOffline = 'nova' | 'prova_real'

interface BaseEvento {
  id: string
  questao: string
  quando: string
}

export type EventoOffline = BaseEvento & (
  | { tipo: 'resposta', alternativa: string, modo?: ModoRespostaOffline }
  | { tipo: 'contestacao', motivo: string | null }
)

export function tamanhoPacoteOffline(restantes: number) {
  return Math.min(30, restantes)
}

export function acaoSincronizacao(evento: EventoOffline, codigo: string | null) {
  if (codigo === null || codigo === '23505') return 'confirmar'
  if (evento.tipo === 'resposta' && codigo === 'DL001') return 'descartar'
  return 'manter'
}
