import { z } from 'npm:zod@4.6.7'
import { esquemas } from '../../supabase/functions/_shared/esquemas/validar.ts'
import { interpretarRetryAfter } from '../../supabase/functions/_shared/provedores/http.ts'
import { ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida, type Modelo, type ProvedorLLM } from '../../supabase/functions/_shared/provedores/provedores.ts'
import { validarResultado } from '../../supabase/functions/_shared/provedores/validar-json.ts'

const retorno = z.object({
  choices: z.array(z.object({ finish_reason: z.literal('stop'), message: z.object({ content: z.string() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number().int().nonnegative(), completion_tokens: z.number().int().nonnegative() }).optional(),
})

export function criarNvidia(modelo: Modelo, chave: string | undefined): ProvedorLLM {
  return {
    id: modelo.id, familia: modelo.familia,
    async gerarJson(pedido) {
      if (!chave) throw new ErroDeProvedor('nvidia_api_key_ausente')
      const { $schema: _versao, $id: _id, ...esquema } = esquemas[pedido.etapa]
      const resposta = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST', redirect: 'error', signal: pedido.sinal,
        headers: { authorization: `Bearer ${chave}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: modelo.modelo,
          messages: pedido.mensagens.map(({ papel, conteudo }) => ({ role: papel === 'sistema' ? 'system' : 'user', content: conteudo })),
          temperature: pedido.temperatura, max_tokens: pedido.maxTokensSaida,
          response_format: { type: 'json_schema', json_schema: { name: pedido.etapa, schema: esquema } },
        }),
      })
      if (!resposta.ok) {
        await resposta.body?.cancel()
        if (resposta.status === 429) throw new ErroDeCota(interpretarRetryAfter(resposta.headers.get('retry-after'), Date.now()))
        throw new ErroDeProvedor('http_provedor', resposta.status)
      }
      const validacao = retorno.safeParse(await resposta.json().catch(() => null))
      if (!validacao.success) throw new ErroDeSaidaInvalida({ status: resposta.status })
      const { choices, usage } = validacao.data
      return validarResultado(pedido.etapa, {
        dados: choices[0]!.message.content, entrada: usage?.prompt_tokens, saida: usage?.completion_tokens, status: resposta.status,
      })
    },
  }
}
