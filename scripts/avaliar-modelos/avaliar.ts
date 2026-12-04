import { normalizarTexto } from '../../supabase/functions/_shared/citacoes.ts'
import { ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida, type Modelo, type PedidoJson, type ProvedoresIA, type ProvedorLLM } from '../../supabase/functions/_shared/provedores/provedores.ts'
import type { Contexto } from '../../supabase/functions/gerar-questoes/handler.ts'
import { promptGerador } from '../../supabase/functions/gerar-questoes/prompt.ts'

export interface CasoGerador {
  id: string
  assunto: string
  fonte: string
  contexto: Omit<Contexto, 'tokens'>
}

interface Sugestao {
  status: 'ok' | 'recusa'
  questao?: { alternativas: { letra: string }[]; gabarito: string }
  citacoes?: { trecho_id: number; citacao: string }[]
}

function conferir(caso: CasoGerador, sugestao: Sugestao) {
  if (sugestao.status === 'recusa') return 'recusa'
  const { questao, citacoes } = sugestao
  const { formato, num_alternativas, trechos } = caso.contexto
  const letras = formato === 'certo_errado' ? 'CE' : 'ABCDEF'.slice(0, num_alternativas)
  if (!questao || questao.alternativas.map(a => a.letra).sort().join('') !== letras || !letras.includes(questao.gabarito)) {
    return 'gabarito_ou_formato_invalido'
  }
  const citacoesValidas = citacoes?.length && citacoes.every(({ trecho_id, citacao }) => {
    const trecho = trechos.find(t => t.id === trecho_id)
    const literal = normalizarTexto(citacao)
    return trecho && Array.from(literal).length >= 20 && normalizarTexto(trecho.texto).includes(literal)
  })
  return citacoesValidas ? 'para_revisao' : 'citacao_invalida'
}

function falha(erro: unknown) {
  if (erro instanceof ErroDeCota) throw erro
  if (erro instanceof ErroDeSaidaInvalida) return { status: erro.codigo, tokens_entrada: erro.uso?.entrada, tokens_saida: erro.uso?.saida }
  return { status: erro instanceof ErroDeProvedor ? erro.codigo : 'falha_de_execucao' }
}

function somarTokens(primeira?: number, segunda?: number) {
  return primeira === undefined || segunda === undefined ? undefined : primeira + segunda
}

async function gerar(llm: ProvedorLLM, pedido: PedidoJson) {
  try {
    return await llm.gerarJson(pedido)
  }
  catch (erro) {
    if (!(erro instanceof ErroDeSaidaInvalida)) throw erro
    const resultado = await llm.gerarJson({ ...pedido, mensagens: [...pedido.mensagens, { papel: 'usuario', conteudo: erro.correcao }] })
      .catch((novaFalha: unknown) => {
        if (!(novaFalha instanceof ErroDeSaidaInvalida)) throw novaFalha
        throw new ErroDeSaidaInvalida({
          status: novaFalha.uso?.status ?? 200,
          entrada: somarTokens(erro.uso?.entrada, novaFalha.uso?.entrada),
          saida: somarTokens(erro.uso?.saida, novaFalha.uso?.saida),
        })
      })
    return { ...resultado, entrada: somarTokens(erro.uso?.entrada, resultado.entrada), saida: somarTokens(erro.uso?.saida, resultado.saida) }
  }
}

export async function compararGeradores(
  modelos: readonly Modelo[], casos: readonly CasoGerador[], provedores: Pick<ProvedoresIA, 'llm'>,
  agora = () => performance.now(),
) {
  const comparacao = []
  for (const caso of casos) {
    const resultados = []
    for (const modelo of modelos) {
      const inicio = agora()
      const resultado = await gerar(provedores.llm(modelo), {
        etapa: 'gerador', temperatura: 0.7, maxTokensSaida: 2500, sinal: AbortSignal.timeout(100_000),
        mensagens: [
          { papel: 'sistema', conteudo: promptGerador },
          { papel: 'usuario', conteudo: JSON.stringify(caso.contexto) },
        ],
      }).then(resposta => ({
        status: conferir(caso, resposta.dados as Sugestao), resposta: resposta.dados,
        tokens_entrada: resposta.entrada, tokens_saida: resposta.saida,
      }), falha)
      resultados.push({ modelo: modelo.id, ...resultado, latencia_ms: Math.round(agora() - inicio), revisao: null })
    }
    comparacao.push({ id: caso.id, assunto: caso.assunto, fonte: caso.fonte, resultados })
  }
  return { casos: comparacao }
}

export function taxaCaracteresCorretos(referencia: string, transcricao: string) {
  const esperado = Array.from(referencia.normalize('NFC').replace(/\r\n/g, '\n').trim())
  const obtido = Array.from(transcricao.normalize('NFC').replace(/\r\n/g, '\n').trim())
  if (!esperado.length) throw new Error('A referência do OCR precisa ter texto.')
  let anterior = esperado.map((_, indice) => indice + 1)
  anterior.unshift(0)
  for (const [indice, caractere] of obtido.entries()) {
    const atual = [indice + 1]
    for (const [coluna, letra] of esperado.entries()) {
      atual.push(Math.min(atual[coluna]! + 1, anterior[coluna + 1]! + 1, anterior[coluna]! + Number(caractere !== letra)))
    }
    anterior = atual
  }
  return Math.max(0, 1 - anterior[esperado.length]! / esperado.length)
}

export interface PaginaOcr {
  id: string
  referencia: string
  imagem: Uint8Array
}

interface ResultadoOcr {
  modelo: string
  status: string
  transcricao?: string
  taxa_caracteres_corretos?: number
  tokens_entrada?: number
  tokens_saida?: number
  latencia_ms: number
}

export async function compararOcr(
  modelos: readonly Modelo[], paginas: readonly PaginaOcr[], provedores: Pick<ProvedoresIA, 'transcrever'>,
  agora = () => performance.now(),
) {
  const comparacao: { id: string; referencia: string; resultados: ResultadoOcr[] }[] = []
  for (const pagina of paginas) {
    const resultados = []
    for (const modelo of modelos) {
      const inicio = agora()
      const resultado = await provedores.transcrever(modelo, pagina.imagem, AbortSignal.timeout(100_000)).then(resposta => ({
        status: 'transcrita', transcricao: resposta.dados,
        taxa_caracteres_corretos: taxaCaracteresCorretos(pagina.referencia, resposta.dados),
        tokens_entrada: resposta.entrada, tokens_saida: resposta.saida,
      }), falha)
      resultados.push({ modelo: modelo.id, ...resultado, latencia_ms: Math.round(agora() - inicio) })
    }
    comparacao.push({ id: pagina.id, referencia: pagina.referencia, resultados })
  }
  const resumo = modelos.map((modelo, indice) => {
    const taxas = comparacao.flatMap(({ resultados }) => {
      const resultado = resultados[indice]
      return resultado?.taxa_caracteres_corretos === undefined ? [] : [resultado.taxa_caracteres_corretos]
    })
    return {
      modelo: modelo.id, paginas_transcritas: taxas.length,
      taxa_media: taxas.length > 0 && taxas.length === paginas.length ? taxas.reduce((soma, taxa) => soma + taxa, 0) / taxas.length : null,
    }
  })
  return { paginas: comparacao, resumo }
}
