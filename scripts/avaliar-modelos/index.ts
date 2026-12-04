import { z } from 'npm:zod@4.6.7'
import { criarProvedores } from '../../supabase/functions/_shared/provedores/http.ts'
import { ErroDeCota, type Modelo } from '../../supabase/functions/_shared/provedores/provedores.ts'
import { compararGeradores, compararOcr } from './avaliar.ts'
import { casosFicticios, modelosFicticios, paginasFicticias, provedoresFicticios } from './ficticio.ts'
import { criarNvidia } from './nvidia.ts'

const texto = z.string().trim().min(1)
const id = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const positivo = z.number().int().positive()
const modelo = z.object({ provedor: z.enum(['gemini', 'groq', 'zai', 'openrouter', 'nvidia']), modelo: texto })
const caso = z.object({
  id, assunto: texto, fonte: texto,
  contexto: z.object({
    formato: z.enum(['multipla_escolha', 'certo_errado']), num_alternativas: positivo.min(2).max(6),
    trechos: z.array(z.object({
      id: positivo, material_id: texto, pagina_inicio: positivo, pagina_fim: positivo, texto,
    })).min(1),
    exemplos_base: z.array(z.unknown()), exemplos_oficiais: z.array(z.unknown()),
  }),
})
const configuracao = z.object({
  gerador: z.object({ principal: modelo, reserva: modelo, casos: z.array(caso).min(1).optional() }).optional(),
  ocr: z.object({
    principal: modelo.extend({ provedor: z.literal('gemini') }), reserva: modelo.extend({ provedor: z.literal('zai') }),
    paginas: z.array(z.object({ id, imagem_jpeg: texto, referencia: texto })).length(20),
  }).optional(),
}).refine(config => config.gerador || config.ocr)

const revisao = z.object({
  aproveitavel: z.boolean(), tempo_segundos: z.number().nonnegative(),
  problemas: z.array(z.enum(['gabarito', 'ambiguidade', 'fonte_insuficiente', 'repeticao'])),
})
const revisoes = z.object({ gerador: z.object({ casos: z.array(z.object({ resultados: z.array(z.object({
  modelo: id, revisao: revisao.nullable(),
})) })) }) })

async function lerJson(caminho: string) {
  return JSON.parse((await Deno.readTextFile(caminho)).replace(/^\uFEFF/, '')) as unknown
}

function resumir(dados: z.infer<typeof revisoes>) {
  const resultados = dados.gerador.casos.flatMap(caso => caso.resultados)
  return [...new Set(resultados.map(r => r.modelo))].map((modelo) => {
    const comparacoes = resultados.filter(r => r.modelo === modelo)
    const avaliadas = comparacoes.flatMap(r => r.revisao ? [r.revisao] : [])
    return {
      modelo, total: comparacoes.length, revisadas: avaliadas.length,
      proporcao_aproveitavel: avaliadas.length ? avaliadas.filter(r => r.aproveitavel).length / avaliadas.length : null,
      tempo_medio_segundos: avaliadas.length ? avaliadas.reduce((total, r) => total + r.tempo_segundos, 0) / avaliadas.length : null,
      problemas: avaliadas.flatMap(r => r.problemas),
    }
  })
}

function modelos({ principal, reserva }: { principal: z.infer<typeof modelo>; reserva: z.infer<typeof modelo> }): Modelo[] {
  return Object.entries({ principal, reserva }).map(([id, modelo]) => ({ id, familia: modelo.provedor, ...modelo }))
}

async function reais(caminho: string) {
  const resultado = configuracao.safeParse(await lerJson(caminho))
  if (!resultado.success) {
    const campos = resultado.error.issues.map(erro => erro.path.join('.')).filter(Boolean)
    throw new Error(`Configuração da avaliação inválida${campos.length ? ` (${campos.join(', ')})` : ''}.`)
  }
  const { gerador, ocr } = resultado.data
  const provedores = criarProvedores(nome => Deno.env.get(nome))
  const gerar = gerador && await compararGeradores(modelos(gerador), gerador.casos ?? casosFicticios, {
    llm: modelo => modelo.provedor === 'nvidia' ? criarNvidia(modelo, Deno.env.get('NVIDIA_API_KEY')) : provedores.llm(modelo),
  })
  const reconhecer = ocr && await compararOcr(modelos(ocr), await Promise.all(ocr.paginas.map(async pagina => ({
    id: pagina.id, referencia: pagina.referencia, imagem: await Deno.readFile(pagina.imagem_jpeg),
  }))), provedores)
  return { modo: 'manual', gerador: gerar, ocr: reconhecer }
}

async function executar(args: string[]) {
  if (!args.length || (args.length === 1 && args[0] === '--fake')) {
    const provedores = provedoresFicticios()
    return {
      modo: 'ficticio',
      gerador: await compararGeradores(modelosFicticios, casosFicticios, provedores, () => 0),
      ocr: await compararOcr(modelosFicticios, paginasFicticias, provedores, () => 0),
    }
  }
  const [opcao, caminho] = args
  if (args.length === 2 && caminho) {
    if (opcao === '--config') return reais(caminho)
    if (opcao === '--resumir') {
      const dados = revisoes.safeParse(await lerJson(caminho))
      if (dados.success) return resumir(dados.data)
      throw new Error('Relatório inválido. Confira os campos de revisão.')
    }
  }
  throw new Error('Use --fake, --config caminho.json ou --resumir relatorio.json.')
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await executar(Deno.args), null, 2))
  }
  catch (erro) {
    if (erro instanceof ErroDeCota) console.error(`Cota atingida. Tente novamente após ${erro.tentarDepoisEm.toISOString()}.`)
    else if (erro instanceof SyntaxError || erro instanceof Deno.errors.NotFound || erro instanceof Deno.errors.NotCapable) {
      console.error('Confira os caminhos, o JSON e as permissões do Deno.')
    }
    else console.error(erro instanceof Error ? erro.message : 'Falha ao executar a avaliação.')
    Deno.exitCode = 1
  }
}
