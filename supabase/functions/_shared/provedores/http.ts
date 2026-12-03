import { Buffer } from 'node:buffer'
import { z } from 'npm:zod@4.6.7'
import { ErroDeCota, ErroDeProvedor, type ProvedoresIngestao } from './ingestao.ts'

// Corpo de prompts/ocr.md (v1). A paridade é conferida no teste de contrato.
export const PROMPT_OCR = `Transcreva TODO o texto desta página de livro/prova em português, na ordem de leitura, preservando parágrafos, listas,
numeração de questões e alternativas (A), (B)... Tabelas: uma linha por linha da tabela, células separadas por " | ".
Não resuma, não corrija o conteúdo, não acrescente nada. Se um trecho estiver ilegível, escreva [ilegível].
Não transcreva cabeçalho/rodapé repetitivo (título do livro, número da página).`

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

const embeddings = z.object({
  data: z.array(z.object({ index: z.number().int().nonnegative(), embedding: z.array(z.number()) })),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative() }).optional(),
})
const erroCloudflare = z.object({ errors: z.array(z.object({ code: z.number() })) })

export function interpretarRetryAfter(cabecalho: string | null, agora: number, alternativa = agora + 60_000) {
  if (cabecalho === null) return new Date(alternativa)
  const atraso = /^\d+$/.test(cabecalho) ? agora + Number(cabecalho) * 1000 : Date.parse(cabecalho)
  return new Date(Number.isFinite(new Date(atraso).getTime()) ? Math.max(atraso, agora) : alternativa)
}

export function criarProvedores(
  segredo: (nome: string) => string | undefined,
  enviar: typeof fetch = fetch,
  agora: () => number = Date.now,
): ProvedoresIngestao {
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

  return {
    async transcrever(modelo, imagem, sinal) {
      if (modelo.provedor !== 'gemini' || !/^[a-z0-9][a-z0-9.-]+$/i.test(modelo.modelo)) {
        throw new ErroDeProvedor('provedor_ocr_indisponivel', null, true)
      }
      const { corpo, status } = await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo.modelo}:generateContent`,
        { 'x-goog-api-key': exigir('GEMINI_API_KEY') },
        {
          contents: [{ role: 'user', parts: [
            { text: PROMPT_OCR },
            { inlineData: { mimeType: 'image/jpeg', data: Buffer.from(imagem).toString('base64') } },
          ] }],
          generationConfig: { temperature: 0, maxOutputTokens: 8192 },
        },
        sinal,
      )
      const resultado = ocr.safeParse(corpo)
      if (!resultado.data) throw new ErroDeProvedor('ocr_resposta_invalida', status)
      const { candidates, usageMetadata: uso } = resultado.data
      return {
        dados: candidates[0]!.content.parts.filter(parte => !parte.thought).map(parte => parte.text ?? '').join(''),
        entrada: uso?.promptTokenCount, saida: (uso?.candidatesTokenCount ?? 0) + (uso?.thoughtsTokenCount ?? 0), status,
      }
    },
    async embutir(modelo, textos, sinal) {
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
    },
  }
}
