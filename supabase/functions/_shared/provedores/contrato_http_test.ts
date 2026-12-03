import assert from 'node:assert/strict'
import { criarProvedores } from './http.ts'
import { ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida, type Modelo, type PedidoJson } from './provedores.ts'

const modelos: Modelo[] = [
  { id: 'gemini:ficticio', provedor: 'gemini', modelo: 'ficticio', familia: 'google' },
  { id: 'groq:ficticio', provedor: 'groq', modelo: 'openai/gpt-oss-120b', familia: 'openai' },
  { id: 'openrouter:ficticio', provedor: 'openrouter', modelo: 'exemplo/modelo:free', familia: 'exemplo' },
  { id: 'zai:ficticio', provedor: 'zai', modelo: 'glm-4.7-flash', familia: 'zhipu' },
]
const pedido: PedidoJson = {
  etapa: 'gerador', temperatura: 0, maxTokensSaida: 500,
  mensagens: [{ papel: 'usuario', conteudo: 'Entrada fictícia.' }],
  sinal: new AbortController().signal,
}

for (const modelo of modelos) {
  Deno.test(`contrato HTTP local de ${modelo.provedor} valida JSON, 429 e 503`, async () => {
    const agora = Date.UTC(2026, 0, 1)
    let resposta: () => Response
    let corpo: Record<string, unknown> | null = null
    const servidor = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {} }, async (requisicao) => {
      corpo = await requisicao.json()
      return resposta()
    })
    const adaptador = criarProvedores(
      () => 'valor-ficticio',
      (url, opcoes) => fetch(`http://127.0.0.1:${servidor.addr.port}${new URL(String(url)).pathname}`, opcoes),
      () => agora,
    ).llm(modelo)
    const simular = (texto: string) => Response.json(modelo.provedor === 'gemini'
      ? { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: texto }] } }] }
      : { choices: [{ finish_reason: 'stop', message: { content: texto } }] })

    try {
      resposta = () => simular('{"status":"recusa"}')
      assert.deepEqual((await adaptador.gerarJson(pedido)).dados, { status: 'recusa' })
      assert.ok(corpo)
      const opcoes = corpo as Record<string, { type?: string; responseMimeType?: string }>
      if (modelo.provedor === 'gemini') assert.equal(opcoes.generationConfig?.responseMimeType, 'application/json')
      if (modelo.provedor === 'groq') assert.equal(opcoes.response_format?.type, 'json_schema')
      if (modelo.provedor === 'openrouter') assert.equal(opcoes.response_format?.type, 'json_object')
      if (modelo.provedor === 'zai') assert.equal(opcoes.response_format, undefined)

      resposta = () => simular('{"status":"ficticio"}')
      await assert.rejects(adaptador.gerarJson(pedido), ErroDeSaidaInvalida)
      resposta = () => new Response(null, { status: 429, headers: { 'Retry-After': '75' } })
      await assert.rejects(adaptador.gerarJson(pedido), (erro: unknown) =>
        erro instanceof ErroDeCota && erro.tentarDepoisEm.getTime() === agora + 75_000)
      resposta = () => new Response(null, { status: 503 })
      await assert.rejects(adaptador.gerarJson(pedido), (erro: unknown) =>
        erro instanceof ErroDeProvedor && erro.transitorio && erro.status === 503)
    }
    finally {
      await servidor.shutdown()
    }
  })
}

Deno.test('rotas pagas do OpenRouter e Z.ai são recusadas antes da rede', async () => {
  const provedores = criarProvedores(() => 'valor-ficticio', () => { throw new Error('Não deve usar HTTP') })
  for (const provedor of ['openrouter', 'zai']) {
    const adaptador = provedores.llm({ id: 'ficticio', familia: 'ficticia', provedor, modelo: 'exemplo/modelo-pago' })
    await assert.rejects(adaptador.gerarJson(pedido), { message: `modelo_${provedor}_fora_do_plano_gratuito` })
  }
})
