import { Buffer } from 'node:buffer'
import { z } from 'npm:zod@4.6.7'
import { esquemas } from '../esquemas/validar.ts'
import { ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida, OCR_SEM_TEXTO, type Mensagem, type Modelo, type PedidoJson, type ProvedoresIA } from './provedores.ts'
import { validarResultado } from './validar-json.ts'

// Corpo de prompts/ocr.md (v2). A paridade é conferida no teste de contrato.
export const PROMPT_OCR = `Transcreva TODO o texto desta página de livro/prova em português, na ordem de leitura, preservando parágrafos, listas,
numeração de questões e alternativas (A), (B)... Tabelas: uma linha por linha da tabela, células separadas por " | ".
Não resuma, não corrija o conteúdo, não acrescente nada. Se um trecho estiver ilegível, escreva [ilegível].
Não transcreva cabeçalho/rodapé repetitivo (título do livro, número da página).
Se a página não tiver texto além do cabeçalho ou rodapé descartado, responda somente ${OCR_SEM_TEXTO}.`

const ocr = z.object({
  candidates: z.array(z.object({
    finishReason: z.literal('STOP'),
    content: z.object({ parts: z.array(z.object({ text: z.string().optional(), thought: z.boolean().optional() })) }),
  })).min(1),
  usageMetadata: z.object({
    promptTokenCount: z.number().int().nonnegative().optional(),
    candidatesTokenCount: z.number().int().nonnegative().optional(),
    thoughtsTokenCount: z.number().int().nonnegative().optional(),
  }).optional(),
})

const vetor = z.array(z.number().min(-65504).max(65504)).length(1024)
const embeddings = z.object({
  data: z.array(z.object({ index: z.number().int().nonnegative(), embedding: vetor })),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative() }).optional(),
})
const erroCloudflare = z.object({ errors: z.array(z.object({ code: z.number() })) })
const chat = z.object({
  choices: z.array(z.object({
    finish_reason: z.literal('stop'),
    message: z.object({ content: z.string() }),
  })).min(1),
  usage: z.object({
    prompt_tokens: z.number().int().nonnegative().optional(),
    completion_tokens: z.number().int().nonnegative().optional(),
  }).optional(),
})
const endpointsChat = {
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', segredo: 'GROQ_API_KEY' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', segredo: 'OPENROUTER_API_KEY' },
  zai: { url: 'https://api.z.ai/api/paas/v4/chat/completions', segredo: 'ZAI_API_KEY' },
} as const
const groqComEsquema = new Set(['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'])
const zaiComJson = /^(glm-5\.4|glm-5\.3(?:-flash)?)$/i
const idGemini = /^[a-z0-9][a-z0-9.-]+$/i
type PedidoChat = Omit<PedidoJson, 'etapa'> & { etapa?: PedidoJson['etapa'] }

// O Gemini recebe o subconjunto de JSON Schema que o endpoint documenta.
// As demais restrições continuam na validação local do esquema completo.
function esquemaGemini(esquema: Record<string, unknown>): Record<string, unknown> {
  const aceitas = new Set(['type', 'description', 'enum', 'required', 'minimum', 'maximum', 'minItems', 'maxItems', 'additionalProperties'])
  const saida = Object.fromEntries(Object.entries(esquema).filter(([chave]) => aceitas.has(chave)))
  if (esquema.properties) {
    saida.properties = Object.fromEntries(Object.entries(esquema.properties as Record<string, Record<string, unknown>>)
      .map(([nome, valor]) => [nome, esquemaGemini(valor)]))
  }
  if (esquema.items) saida.items = esquemaGemini(esquema.items as Record<string, unknown>)
  return saida
}

function partesGemini(mensagem: Mensagem) {
  const partes: object[] = [{ text: mensagem.conteudo }]
  if (mensagem.imagemBase64) partes.push({ inlineData: {
    mimeType: mensagem.imagemBase64.mime, data: mensagem.imagemBase64.dados,
  } })
  return partes
}

export function interpretarRetryAfter(cabecalho: string | null, agora: number, alternativa = agora + 60_000) {
  if (cabecalho === null) return new Date(alternativa)
  const atraso = /^\d+$/.test(cabecalho) ? agora + Number(cabecalho) * 1000 : Date.parse(cabecalho)
  return new Date(Number.isFinite(new Date(atraso).getTime()) ? Math.max(atraso, agora) : alternativa)
}

export function criarProvedores(
  segredo: (nome: string) => string | undefined,
  enviar: typeof fetch = fetch,
  agora: () => number = Date.now,
): ProvedoresIA {
  function exigir(nome: string) {
    const valor = segredo(nome)
    if (!valor) throw new ErroDeProvedor(`${nome.toLowerCase()}_ausente`, null, true)
    return valor
  }

  async function post(url: string, headers: Record<string, string>, corpo: unknown, sinal: AbortSignal, cloudflare = false) {
    const resposta = await enviar(url, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(corpo),
      signal: sinal, redirect: 'error',
    })
    if (resposta.status === 429) {
      const atual = agora()
      let alternativa = atual + 60_000
      if (cloudflare && !resposta.headers.has('retry-after')) {
        const erro = erroCloudflare.safeParse(await resposta.json().catch(() => null))
        if (erro.data?.errors.some(({ code }) => code === 3036)) alternativa = (Math.floor(atual / 86_400_000) + 1) * 86_400_000
      }
      await resposta.body?.cancel().catch(() => {})
      throw new ErroDeCota(interpretarRetryAfter(resposta.headers.get('retry-after'), atual, alternativa))
    }
    if (!resposta.ok) {
      await resposta.body?.cancel().catch(() => {})
      throw new ErroDeProvedor('http_provedor', resposta.status, resposta.status >= 500 || [401, 403, 408, 404].includes(resposta.status))
    }
    const corpoResposta = await resposta.json().catch(() => null)
    sinal.throwIfAborted()
    return { corpo: corpoResposta, status: resposta.status }
  }

  async function gerarGemini(
    modelo: Modelo, mensagens: Mensagem[],
    config: { temperature: number; maxOutputTokens: number; responseMimeType?: string; responseJsonSchema?: object },
    sinal: AbortSignal,
  ) {
    if (!idGemini.test(modelo.modelo)) throw new ErroDeProvedor('modelo_gemini_invalido')
    const sistema = mensagens.filter(mensagem => mensagem.papel === 'sistema').flatMap(partesGemini)
    const { corpo, status } = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelo.modelo}:generateContent`,
      { 'x-goog-api-key': exigir('GEMINI_API_KEY') },
      {
        systemInstruction: sistema.length ? { parts: sistema } : undefined,
        contents: mensagens.filter(mensagem => mensagem.papel === 'usuario').map(mensagem => ({ role: 'user', parts: partesGemini(mensagem) })),
        generationConfig: config,
      },
      sinal,
    )
    const resultado = ocr.safeParse(corpo)
    if (!resultado.data) {
      if (config.responseJsonSchema) throw new ErroDeSaidaInvalida({ status })
      throw new ErroDeProvedor('ocr_resposta_invalida', status)
    }
    const { candidates, usageMetadata: uso } = resultado.data
    return {
      dados: candidates[0]!.content.parts.filter(parte => !parte.thought).map(parte => parte.text ?? '').join(''),
      entrada: uso?.promptTokenCount, saida: (uso?.candidatesTokenCount ?? 0) + (uso?.thoughtsTokenCount ?? 0), status,
    }
  }

  async function gerarChat(modelo: Modelo, pedido: PedidoChat) {
    if (!Object.hasOwn(endpointsChat, modelo.provedor)) throw new ErroDeProvedor('provedor_json_indisponivel')
    const provedor = modelo.provedor as keyof typeof endpointsChat
    if (provedor === 'openrouter' && !(modelo.modelo.endsWith(':free') || modelo.modelo === 'openrouter/free')) {
      throw new ErroDeProvedor('modelo_openrouter_fora_do_plano_gratuito')
    }
    if (provedor === 'zai' && !modelo.modelo.endsWith('-flash')) {
      throw new ErroDeProvedor('modelo_zai_fora_do_plano_gratuito')
    }
    const { $schema: _versao, $id: _id, ...esquema } = pedido.etapa ? esquemas[pedido.etapa] : {}
    const nativo = provedor === 'groq' && groqComEsquema.has(modelo.modelo)
    const mensagens = pedido.mensagens.map(mensagem => ({
      role: mensagem.papel === 'sistema' ? 'system' : 'user',
      content: mensagem.imagemBase64 ? [
        { type: 'text', text: mensagem.conteudo },
        { type: 'image_url', image_url: { url: `data:${mensagem.imagemBase64.mime};base64,${mensagem.imagemBase64.dados}` } },
      ] : mensagem.conteudo,
    }))
    if (pedido.etapa && !nativo) mensagens.unshift({
      role: 'system', content: `Responda somente com JSON conforme este esquema: ${JSON.stringify(esquema)}`,
    })
    const pedirJson = pedido.etapa && (provedor !== 'zai' || zaiComJson.test(modelo.modelo))
    const endpoint = endpointsChat[provedor]
    const { corpo, status } = await post(endpoint.url, { authorization: `Bearer ${exigir(endpoint.segredo)}` }, {
      model: modelo.modelo, messages: mensagens, temperature: pedido.temperatura,
      max_completion_tokens: provedor === 'groq' ? pedido.maxTokensSaida : undefined,
      max_tokens: provedor !== 'groq' ? pedido.maxTokensSaida : undefined,
      response_format: !pedirJson ? undefined : nativo
        ? { type: 'json_schema', json_schema: { name: pedido.etapa, schema: esquema, strict: false } }
        : { type: 'json_object' },
      provider: provedor === 'openrouter' ? { require_parameters: true } : undefined,
    }, pedido.sinal)
    const resultado = chat.safeParse(corpo)
    if (!resultado.data) {
      if (pedido.etapa) throw new ErroDeSaidaInvalida({ status })
      throw new ErroDeProvedor('ocr_resposta_invalida', status)
    }
    return {
      dados: resultado.data.choices[0]!.message.content,
      entrada: resultado.data.usage?.prompt_tokens, saida: resultado.data.usage?.completion_tokens, status,
    }
  }

  async function embutir(modelo: Modelo, textos: string[], sinal: AbortSignal) {
    if (modelo.provedor === 'gemini') {
      // Cada texto do Gemini consome uma requisição da cota, inclusive em lote.
      if (!idGemini.test(modelo.modelo) || textos.length !== 1) throw new ErroDeProvedor('lote_gemini_invalido')
      const { corpo, status } = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo.modelo}:embedContent`,
        { 'x-goog-api-key': exigir('GEMINI_API_KEY') },
        { content: { parts: [{ text: textos[0] }] }, outputDimensionality: 1024 }, sinal,
      )
      const resultado = z.object({ embedding: z.object({ values: vetor }) }).safeParse(corpo)
      if (!resultado.data) throw new ErroDeProvedor('embeddings_resposta_invalida', status)
      return { dados: [resultado.data.embedding.values], status }
    }
    if (modelo.provedor !== 'cloudflare' || !/^@cf\/[a-z0-9-]+\/[a-z0-9._-]+$/i.test(modelo.modelo)) {
      throw new ErroDeProvedor('provedor_embedding_indisponivel', null, true)
    }
    const conta = encodeURIComponent(exigir('CLOUDFLARE_ACCOUNT_ID'))
    const { corpo, status } = await post(
      `https://api.cloudflare.com/client/v4/accounts/${conta}/ai/v1/embeddings`,
      { authorization: `Bearer ${exigir('CLOUDFLARE_AI_TOKEN')}` },
      { model: modelo.modelo, input: textos }, sinal, true,
    )
    const resultado = embeddings.safeParse(corpo)
    const saida = resultado.data?.data.sort((a, b) => a.index - b.index)
    if (!saida || saida.length !== textos.length || saida.some(({ index }, i) => index !== i)) {
      throw new ErroDeProvedor('embeddings_resposta_invalida', status)
    }
    return { dados: saida.map(({ embedding }) => embedding), entrada: resultado.data?.usage?.prompt_tokens, status }
  }

  return {
    async transcrever(modelo, imagem, sinal) {
      const mensagens: Mensagem[] = [{
        papel: 'usuario', conteudo: PROMPT_OCR,
        imagemBase64: { mime: 'image/jpeg', dados: Buffer.from(imagem).toString('base64') },
      }]
      if (modelo.provedor === 'gemini') return gerarGemini(modelo, mensagens, { temperature: 0, maxOutputTokens: 8192 }, sinal)
      if (modelo.provedor === 'zai') return gerarChat(modelo, { mensagens, temperatura: 0, maxTokensSaida: 8192, sinal })
      throw new ErroDeProvedor('provedor_ocr_indisponivel', null, true)
    },
    embutir,
    embedding(modelo) {
      return { id: modelo.id, dimensoes: 1024, embutir: (textos, sinal) => embutir(modelo, textos, sinal) }
    },
    llm(modelo) {
      return {
        id: modelo.id, familia: modelo.familia,
        async gerarJson(pedido) {
          const resultado = modelo.provedor === 'gemini'
            ? await gerarGemini(modelo, pedido.mensagens, {
                temperature: pedido.temperatura, maxOutputTokens: pedido.maxTokensSaida,
                responseMimeType: 'application/json', responseJsonSchema: esquemaGemini(esquemas[pedido.etapa]),
              }, pedido.sinal)
            : await gerarChat(modelo, pedido)
          return validarResultado(pedido.etapa, resultado)
        },
      }
    },
  }
}
