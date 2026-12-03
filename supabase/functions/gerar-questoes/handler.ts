import { createHash, timingSafeEqual } from 'node:crypto'
import { normalizarTexto, type PaginaTexto } from '../_shared/citacoes.ts'
import { embaralharAlternativas } from '../_shared/embaralhar.ts'
import { executarJson, type BancoProvedores } from '../_shared/provedores/cotas.ts'
import { ErroDeProvedor, type ProvedoresIA } from '../_shared/provedores/provedores.ts'
import { promptGerador } from './prompt.ts'

interface Trecho {
  id: number
  material_id: string
  pagina_inicio: number
  pagina_fim: number
  texto: string
}

export interface Contexto {
  formato: 'multipla_escolha' | 'certo_errado'
  num_alternativas: number
  trechos: Trecho[]
  tokens: number
  exemplos_base: unknown[]
  exemplos_oficiais: unknown[]
}

interface Questao {
  enunciado: string
  alternativas: { letra: string; texto: string }[]
  gabarito: string
  justificativa: string
}

interface Citacao {
  trecho_id: number
  material_id: string
  pagina: number
  citacao: string
}

export interface Sugestao {
  questao: Questao
  citacoes: Citacao[]
}

export interface Tarefa {
  id: number
  etapa: string
  estado: { sugestao?: Sugestao }
}

export interface BancoReposicao extends BancoProvedores {
  reivindicar(): Promise<Tarefa | null>
  contexto(id: number): Promise<Contexto | null>
  paginas(trecho: Trecho): Promise<PaginaTexto[]>
  salvarSugestao(id: number, sugestao: Sugestao): Promise<void>
  gravarPendencia(id: number, sugestao: Sugestao): Promise<void>
  descartar(id: number, motivo: string, falha?: boolean): Promise<void>
}

interface SaidaGerador {
  status: 'ok' | 'recusa'
  questao?: Questao
  citacoes?: { trecho_id: number; citacao: string }[]
}

async function montarSugestao(banco: BancoReposicao, contexto: Contexto, dados: SaidaGerador): Promise<Sugestao | null> {
  const { questao, citacoes } = dados
  if (dados.status !== 'ok' || !questao || !citacoes?.length
    || questao.alternativas.length !== contexto.num_alternativas) return null
  const alternativas = contexto.formato === 'multipla_escolha'
    ? embaralharAlternativas(questao.alternativas, questao.gabarito)
    : questao
  if (!alternativas) return null

  const fontes: Citacao[] = []
  for (const { trecho_id, citacao } of citacoes) {
    const trecho = contexto.trechos.find(t => t.id === trecho_id)
    const literal = normalizarTexto(citacao)
    if (!trecho || Array.from(literal).length < 20 || !normalizarTexto(trecho.texto).includes(literal)) return null
    const paginas = await banco.paginas(trecho)
    const pagina = paginas.find(p => normalizarTexto(p.texto).includes(literal))
    if (!pagina) return null
    fontes.push({ trecho_id, material_id: trecho.material_id, pagina: pagina.pagina, citacao })
  }
  return {
    questao: {
      enunciado: questao.enunciado, justificativa: questao.justificativa,
      alternativas: alternativas.alternativas, gabarito: alternativas.gabarito,
    },
    citacoes: fontes,
  }
}

async function processarTarefa(banco: BancoReposicao, provedores: ProvedoresIA, tarefa: Tarefa, sinal: AbortSignal) {
  if (tarefa.etapa === 'verificacao' && tarefa.estado.sugestao) {
    await banco.gravarPendencia(tarefa.id, tarefa.estado.sugestao)
    return
  }

  const contexto = await banco.contexto(tarefa.id)
  if (!contexto?.trechos.length) {
    await banco.descartar(tarefa.id, 'Sem trechos prontos para gerar a sugestão.')
    return
  }
  const { tokens, ...material } = contexto
  let resposta
  try {
    resposta = await executarJson(banco, provedores, {
      etapa: 'gerador', tarefa: tarefa.id, tokens, familias: [], sinal,
      temperatura: 0.7, maxTokensSaida: 2500,
      mensagens: [
        { papel: 'sistema', conteudo: promptGerador },
        { papel: 'usuario', conteudo: JSON.stringify(material) },
      ],
    })
  }
  catch (erro) {
    if (sinal.aborted || !(erro instanceof ErroDeProvedor)) throw erro
    await banco.descartar(tarefa.id, erro.codigo, erro.transitorio)
    return
  }
  if (resposta.status === 'adiada') return
  const sugestao = await montarSugestao(banco, contexto, resposta.dados as SaidaGerador)
  if (!sugestao) {
    await banco.descartar(tarefa.id, 'O gerador recusou a tarefa ou devolveu questão ou citação inválida.')
    return
  }
  await banco.salvarSugestao(tarefa.id, sugestao)
  await banco.gravarPendencia(tarefa.id, sugestao)
}

export function criarHandler(
  segredo: string | undefined,
  criarDependencias: (sinal: AbortSignal) => { banco: BancoReposicao; provedores: ProvedoresIA },
) {
  const esperado = segredo ? createHash('sha256').update(segredo).digest() : null
  return async (pedido: Request) => {
    const cabecalho = pedido.headers.get('x-cron-secret')
    if (!cabecalho || !esperado || !timingSafeEqual(esperado, createHash('sha256').update(cabecalho).digest())) {
      return Response.json({ erro: 'Acesso negado.' }, { status: 401 })
    }
    if (pedido.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })

    try {
      const trabalho = AbortSignal.timeout(100_000)
      const { banco, provedores } = criarDependencias(AbortSignal.timeout(110_000))
      const tarefa = await banco.reivindicar()
      if (tarefa) await processarTarefa(banco, provedores, tarefa, trabalho)
      return Response.json({ tarefas_processadas: tarefa ? 1 : 0 })
    }
    catch {
      console.error('gerar-questoes: falha_interna')
      return Response.json({ erro: 'Não foi possível processar a tarefa.' }, { status: 500 })
    }
  }
}
