import assert from 'node:assert/strict'
import { Ajv2020 } from 'npm:ajv@8.20.0/dist/2020.js'
import { esquemas, type EtapaJson, validarSaida } from './validar.ts'

const criterios = {
  gabarito_sustentado_pelo_material: true,
  unica_alternativa_correta: true,
  distratores_refutados_pelo_material: true,
  enunciado_claro_e_completo: true,
  dentro_do_assunto: true,
  estilo_compativel_com_a_banca: true,
  sem_pista_gramatical_ou_obvia: true,
  sem_conhecimento_externo_necessario: true,
}
const citacao = { trecho_id: 7, citacao: 'Trecho fictício do material.' }
const resposta = { resposta: 'A', confianca: 0.8, outras_defensaveis: [], raciocinio: 'Exemplo.', citacoes: [citacao] }
const casos: Record<EtapaJson, { validos: unknown[]; invalidos: unknown[] }> = {
  gerador: {
    validos: [
      { status: 'recusa', motivo_recusa: 'Material fictício insuficiente.' },
      { status: 'ok', questao: {
        enunciado: 'Qual é a resposta de exemplo?',
        alternativas: [{ letra: 'A', texto: 'Um' }, { letra: 'B', texto: 'Dois' }],
        gabarito: 'A', justificativa: 'Esta é uma justificativa fictícia do material de exemplo.',
        por_que_as_outras_estao_erradas: [{ letra: 'B', motivo: 'Incorreta no exemplo.' }],
      }, citacoes: [{ ...citacao, sustenta: 'A' }] },
    ],
    invalidos: [{ status: 'pronto' }, { status: 'ok', citacoes: [] }, { status: 'recusa', campo_extra: true }],
  },
  respondedor: {
    validos: [resposta, { ...resposta, citacoes: [{ ...citacao, citacao: '📚'.repeat(20) }] }],
    invalidos: [
      { ...resposta, confianca: 2 },
      { ...resposta, citacoes: [{ ...citacao, trecho_id: 7.5 }] },
      { ...resposta, citacoes: [{ ...citacao, citacao: '📚'.repeat(19) }] },
    ],
  },
  auditor: {
    validos: [{ veredito: 'aprovar', gabarito_auditor: 'A', criterios, problemas: [] }],
    invalidos: [
      { veredito: 'aprovar', gabarito_auditor: 'A', criterios: {}, problemas: [] },
      { veredito: 'reprovar', gabarito_auditor: 'G', criterios, problemas: [] },
    ],
  },
  estruturacao: {
    validos: [{ questoes: [{ numero: 1, enunciado: 'Questão fictícia.', alternativas: [], assunto_codigo: '' }] }],
    invalidos: [{ questoes: [{ numero: 0, enunciado: 'Questão fictícia.', alternativas: [], assunto_codigo: '' }] }, { questoes: 'inválido' }],
  },
}

const ajv = new Ajv2020({ strict: true })
Deno.test('contrato de importação aceita o lote fictício e rejeita a saída sem fonte', async () => {
  const esquema = JSON.parse(await Deno.readTextFile(new URL('../../../../esquemas/lote-questoes.schema.json', import.meta.url)))
  const lote = JSON.parse(await Deno.readTextFile(new URL('../../../../exemplos/lote-questoes.exemplo.json', import.meta.url)))
  assert.equal(ajv.validateSchema(esquema), true)
  const validar = ajv.compile(esquema)
  assert.equal(validar(lote), true)
  lote.questoes[0].citacoes = []
  assert.equal(validar(lote), false)
})

for (const etapa of Object.keys(esquemas) as EtapaJson[]) {
  Deno.test(`Zod e JSON Schema 2020-12 concordam em ${etapa}`, async () => {
    const fonte = new URL(`../../../../esquemas/${etapa}.schema.json`, import.meta.url)
    const esquema = JSON.parse(await Deno.readTextFile(fonte))
    assert.deepEqual(esquemas[etapa], esquema, 'Rode node scripts/gerar-esquemas-edge.mjs.')
    assert.equal(ajv.validateSchema(esquema), true)
    const validarJsonSchema = ajv.compile(esquema)
    for (const valido of casos[etapa].validos) {
      assert.equal(validarJsonSchema(valido), true)
      assert.deepEqual(validarSaida(etapa, valido), valido)
    }
    for (const invalido of casos[etapa].invalidos) {
      assert.equal(validarJsonSchema(invalido), false)
      assert.throws(() => validarSaida(etapa, invalido))
    }
  })
}
