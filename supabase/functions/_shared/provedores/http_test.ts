import assert from 'node:assert/strict'
import { criarProvedores, interpretarRetryAfter, PROMPT_OCR } from './http.ts'
import { ErroDeCota, ErroDeProvedor } from './provedores.ts'

const GEMINI = { id: 'gemini:ficticio', provedor: 'gemini', modelo: 'ficticio', familia: 'google' }
const CLOUDFLARE = { id: 'cloudflare:ficticio', provedor: 'cloudflare', modelo: '@cf/baai/bge-m3', familia: 'baai' }
const AGORA = Date.UTC(2026, 0, 1, 23)
const sinal = new AbortController().signal

Deno.test('o texto empacotado para o Edge corresponde ao prompt OCR v1 do projeto', async () => {
  const caminho = new URL('../../../../prompts/ocr.md', import.meta.url)
  const fonte = await Deno.readTextFile(caminho)
  assert.equal(fonte.replaceAll('\r\n', '\n').split('\n\n').slice(2).join('\n\n').trim(), PROMPT_OCR)
})

Deno.test('adaptador Gemini envia JPEG inline e devolve apenas o texto transcrito', async () => {
  const adaptadores = criarProvedores(() => 'valor-ficticio', async (url, opcoes) => {
    assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/models/ficticio:generateContent')
    assert.equal(opcoes?.signal, sinal)
    const corpo = JSON.parse(String(opcoes?.body))
    assert.equal(corpo.generationConfig.temperature, 0)
    assert.deepEqual(corpo.contents[0].parts[1].inlineData, { mimeType: 'image/jpeg', data: 'AQID' })
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'interno', thought: true }, { text: 'Página fictícia.' }] } }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 8, thoughtsTokenCount: 4 },
    })
  })
  assert.deepEqual(await adaptadores.transcrever(GEMINI, new Uint8Array([1, 2, 3]), sinal), {
    dados: 'Página fictícia.', entrada: 120, saida: 12, status: 200,
  })
})

Deno.test('adaptador Cloudflare envia o lote e ordena os vetores pelo índice de entrada', async () => {
  const vetor = Array.from({ length: 1024 }, () => 0.125)
  const segundo = vetor.map(x => -x)
  const adaptadores = criarProvedores(() => 'valor-ficticio', async (url, opcoes) => {
    assert.equal(String(url), 'https://api.cloudflare.com/client/v4/accounts/valor-ficticio/ai/v1/embeddings')
    assert.deepEqual(JSON.parse(String(opcoes?.body)), { model: '@cf/baai/bge-m3', input: ['Trecho fictício.', 'Outro trecho fictício.'] })
    assert.equal(new Headers(opcoes?.headers).get('authorization'), 'Bearer valor-ficticio')
    return Response.json({ data: [{ index: 1, embedding: segundo }, { index: 0, embedding: vetor }], usage: { prompt_tokens: 12 } })
  })
  assert.deepEqual(await adaptadores.embutir(CLOUDFLARE, ['Trecho fictício.', 'Outro trecho fictício.'], sinal), {
    dados: [vetor, segundo], entrada: 12, status: 200,
  })
})

Deno.test('Gemini Embedding processa um texto por reserva e pede 1.024 dimensões', async () => {
  const vetor = Array.from({ length: 1024 }, () => 0.125)
  const adaptadores = criarProvedores(() => 'valor-ficticio', async (url, opcoes) => {
    assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent')
    assert.deepEqual(JSON.parse(String(opcoes?.body)), {
      content: { parts: [{ text: 'Trecho fictício.' }] }, outputDimensionality: 1024,
    })
    return Response.json({ embedding: { values: vetor } })
  })
  const gemini = adaptadores.embedding({ ...GEMINI, modelo: 'gemini-embedding-2' })
  assert.equal(gemini.dimensoes, 1024)
  assert.deepEqual((await gemini.embutir(['Trecho fictício.'], sinal)).dados, [vetor])
  await assert.rejects(gemini.embutir(['Primeiro', 'Segundo'], sinal), { message: 'lote_gemini_invalido' })
})

Deno.test('429 respeita Retry-After em segundos e em data HTTP; cota diária do Cloudflare espera meia-noite UTC', async () => {
  assert.equal(interpretarRetryAfter('90', AGORA).getTime(), AGORA + 90_000)
  assert.equal(interpretarRetryAfter(new Date(AGORA + 240_000).toUTCString(), AGORA).getTime(), AGORA + 240_000)
  assert.equal(interpretarRetryAfter('inválido', AGORA).getTime(), AGORA + 60_000)

  const adaptadores = criarProvedores(() => 'valor-ficticio', () =>
    Promise.resolve(Response.json({ errors: [{ code: 3036 }] }, { status: 429 })), () => AGORA)
  await assert.rejects(adaptadores.embutir(CLOUDFLARE, ['Trecho fictício.'], sinal), (erro: unknown) =>
    erro instanceof ErroDeCota && erro.tentarDepoisEm.toISOString() === '2026-01-02T00:00:00.000Z')
})

Deno.test('chave ausente e HTTP 503 são falhas recuperáveis sem expor a resposta', async () => {
  const semChave = criarProvedores(() => undefined, () => { throw new Error('Não deve usar HTTP') })
  const comFalha = criarProvedores(() => 'valor-ficticio', () => Promise.resolve(new Response('corpo fictício', { status: 503 })))
  await assert.rejects(semChave.transcrever(GEMINI, new Uint8Array(), sinal), (erro: unknown) =>
    erro instanceof ErroDeProvedor && erro.transitorio && erro.message === 'gemini_api_key_ausente')
  await assert.rejects(comFalha.transcrever(GEMINI, new Uint8Array(), sinal), (erro: unknown) =>
    erro instanceof ErroDeProvedor && erro.transitorio && erro.status === 503 && !erro.message.includes('corpo'))
})

Deno.test('OCR truncado e JSON de embeddings inválido são recusados', async () => {
  const comFalha = criarProvedores(() => 'valor-ficticio', () =>
    Promise.resolve(Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Parcial' }] } }] })))
  await assert.rejects(comFalha.transcrever(GEMINI, new Uint8Array(), sinal), { message: 'ocr_resposta_invalida' })
  await assert.rejects(comFalha.embutir(CLOUDFLARE, ['Trecho fictício.'], sinal), { message: 'embeddings_resposta_invalida' })
})
