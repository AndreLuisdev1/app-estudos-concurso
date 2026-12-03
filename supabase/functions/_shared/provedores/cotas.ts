import {
  ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida, ErroTransitorio,
  type Etapa, type Modelo, type PedidoJson, type ProvedoresIA, type Resultado,
} from './provedores.ts'

export interface RegistroProvedor {
  modelo: string
  etapa: Etapa
  tarefa?: number
  material?: string
  estimados: number
  entrada: number
  saida: number
  latencia: number
  status: number | null
  sucesso: boolean
  erro?: string
  bloquearAte?: string
}

export interface BancoProvedores {
  escolherModelo(etapa: Etapa, tokens: number, familias?: string[], ignorados?: string[]): Promise<Modelo | null>
  reservarCota(modelo: string, tokens: number): Promise<boolean>
  registrarExecucao(registro: RegistroProvedor): Promise<void>
  proximaCota(etapa: Etapa, tokens: number, modelo?: string): Promise<string | null>
  adiarTarefa(tarefa: number, ate: string): Promise<void>
}

type Cota = Pick<BancoProvedores, 'reservarCota' | 'registrarExecucao' | 'proximaCota'>
type Contexto = Pick<RegistroProvedor, 'etapa' | 'material' | 'tarefa' | 'estimados'> & { modelo: string }

export async function esperarCota(banco: Pick<BancoProvedores, 'proximaCota'>, etapa: Etapa, tokens: number, agora: number, modelo?: string) {
  const horario = await banco.proximaCota(etapa, tokens, modelo)
  const ms = horario ? Date.parse(horario) : NaN
  return new Date(ms > agora ? ms : agora + 120_000)
}

export async function executarChamada<T>(
  banco: Cota,
  contexto: Contexto,
  trabalho: AbortSignal,
  executar: (sinal: AbortSignal) => Promise<Resultado<T>>,
  agora: () => number = Date.now,
): Promise<T> {
  const { modelo, etapa, estimados } = contexto
  trabalho.throwIfAborted()
  if (!await banco.reservarCota(modelo, estimados)) {
    throw new ErroDeCota(await esperarCota(banco, etapa, estimados, agora(), modelo), false)
  }

  const inicio = agora()
  const sinal = AbortSignal.any([trabalho, AbortSignal.timeout(60_000)])
  let resultado: Resultado<T>
  try {
    resultado = await executar(sinal)
  }
  catch (falha) {
    const cota = falha instanceof ErroDeCota
    const erro = falha instanceof ErroDeProvedor
      ? falha
      : new ErroTransitorio(sinal.aborted ? 'tempo_do_provedor' : 'falha_do_provedor')
    const uso = erro instanceof ErroDeSaidaInvalida ? erro.uso : undefined
    await banco.registrarExecucao({
      ...contexto, entrada: uso?.entrada ?? estimados, saida: uso?.saida ?? 0,
      latencia: agora() - inicio, status: cota ? 429 : erro.status, sucesso: false,
      erro: cota ? 'cota' : erro.codigo, bloquearAte: cota ? falha.tentarDepoisEm.toISOString() : undefined,
    })
    throw cota ? falha : erro
  }
  await banco.registrarExecucao({
    ...contexto, entrada: resultado.entrada ?? estimados, saida: resultado.saida ?? 0,
    latencia: agora() - inicio, status: resultado.status, sucesso: true,
  })
  return resultado.dados
}

interface PedidoTarefa extends PedidoJson {
  tarefa: number
  tokens: number
  familias: string[]
}

type ExecucaoJson = { status: 'ok'; modelo: Modelo; dados: unknown } | { status: 'adiada'; ate: string }

export async function executarJson(
  banco: BancoProvedores,
  provedores: Pick<ProvedoresIA, 'llm'>,
  pedido: PedidoTarefa,
  agora: () => number = Date.now,
): Promise<ExecucaoJson> {
  const { etapa, tarefa, tokens, familias, sinal } = pedido
  const ignorados: string[] = []
  let ultimoTransitorio: ErroDeProvedor | undefined

  async function adiar(ate: Date): Promise<ExecucaoJson> {
    const horario = ate.toISOString()
    await banco.adiarTarefa(tarefa, horario)
    return { status: 'adiada', ate: horario }
  }

  while (true) {
    sinal.throwIfAborted()
    const modelo = await banco.escolherModelo(etapa, tokens, familias, ignorados)
    if (!modelo || ignorados.includes(modelo.id)) {
      if (ultimoTransitorio) throw ultimoTransitorio
      return adiar(await esperarCota(banco, etapa, tokens, agora()))
    }
    ignorados.push(modelo.id)
    const contexto = { modelo: modelo.id, etapa, tarefa, estimados: tokens }
    const adaptador = provedores.llm(modelo)
    let mensagens = pedido.mensagens
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      try {
        const dados = await executarChamada(banco, contexto, sinal,
          limite => adaptador.gerarJson({ ...pedido, mensagens, sinal: limite }), agora)
        return { status: 'ok', modelo, dados }
      }
      catch (falha) {
        sinal.throwIfAborted()
        if (falha instanceof ErroDeSaidaInvalida && tentativa === 0) {
          mensagens = [...mensagens, { papel: 'sistema', conteudo: falha.correcao }]
          continue
        }
        if (falha instanceof ErroDeCota) {
          if (falha.resposta429) return adiar(falha.tentarDepoisEm)
          break
        }
        if (!(falha instanceof ErroDeProvedor && falha.transitorio)) throw falha
        // O seletor tenta outro identificador, mesmo quando a família disponível é a mesma.
        ultimoTransitorio = falha
        break
      }
    }
  }
}
