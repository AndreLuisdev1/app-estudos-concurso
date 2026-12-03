import assert from 'node:assert/strict'
import { executarJson, type BancoProvedores, type RegistroProvedor } from './cotas.ts'
import { FakeAdapter } from './fake.ts'
import { ErroDeCota, ErroDeProvedor, ErroDeSaidaInvalida } from './provedores.ts'

const agora = Date.UTC(2026, 0, 1)
const google = { id: 'gemini:ficticio', provedor: 'gemini', modelo: 'ficticio', familia: 'google' }
const openai = { id: 'groq:ficticio', provedor: 'groq', modelo: 'ficticio', familia: 'openai' }
const alibaba = { id: 'groq:auditor-ficticio', provedor: 'groq', modelo: 'auditor-ficticio', familia: 'alibaba' }
const auditoria = {
  veredito: 'aprovar', gabarito_auditor: 'A',
  criterios: Object.fromEntries([
    'gabarito_sustentado_pelo_material', 'unica_alternativa_correta', 'distratores_refutados_pelo_material',
    'enunciado_claro_e_completo', 'dentro_do_assunto', 'estilo_compativel_com_a_banca',
    'sem_pista_gramatical_ou_obvia', 'sem_conhecimento_externo_necessario',
  ].map(criterio => [criterio, true])),
  problemas: [],
}

function cenario() {
  const fake = new FakeAdapter()
  const registros: RegistroProvedor[] = []
  const adiamentos: [number, string][] = []
  const reservas: string[] = []
  const banco: BancoProvedores = {
    escolherModelo(_etapa, _tokens, familias = [], ignorados = []) {
      const candidatos = [google, openai, alibaba].filter(modelo => !ignorados.includes(modelo.id))
      candidatos.sort((a, b) => Number(familias.includes(a.familia)) - Number(familias.includes(b.familia)))
      return Promise.resolve(candidatos[0] ?? null)
    },
    reservarCota(modelo) {
      reservas.push(modelo)
      return Promise.resolve(true)
    },
    registrarExecucao(registro) {
      registros.push(registro)
      return Promise.resolve()
    },
    proximaCota() {
      return Promise.resolve(new Date(agora + 86_400_000).toISOString())
    },
    adiarTarefa(tarefa, ate) {
      adiamentos.push([tarefa, ate])
      return Promise.resolve()
    },
  }
  const executar = () => executarJson(banco, fake, {
    etapa: 'auditor', tarefa: 42, familias: ['google', 'openai'], tokens: 4500,
    mensagens: [{ papel: 'usuario', conteudo: 'Audite o exemplo fictício.' }],
    temperatura: 0, maxTokensSaida: 500, sinal: new AbortController().signal,
  }, () => agora)
  return { fake, executar, registros, adiamentos, reservas, banco }
}

Deno.test('auditor evita as famílias do gerador e do respondedor', async () => {
  const { fake, executar, registros } = cenario()
  fake.json.push(auditoria)
  const resultado = await executar()
  assert.equal(resultado.status, 'ok')
  if (resultado.status === 'ok') {
    assert.equal(resultado.modelo.familia, 'alibaba')
    assert.deepEqual(resultado.dados, auditoria)
  }
  assert.deepEqual(fake.chamadas, [alibaba.id])
  assert.equal(registros[0]?.tarefa, 42)
})

Deno.test('repete o JSON inválido uma vez com outra reserva e sem reenviar a resposta', async () => {
  const { fake, executar, reservas, registros } = cenario()
  fake.json.push({ resposta_privada: 'texto fictício que deve ficar fora da retentativa' }, auditoria)
  assert.equal((await executar()).status, 'ok')
  assert.deepEqual(reservas, [alibaba.id, alibaba.id])
  assert.deepEqual(registros.map(x => [x.sucesso, x.erro]), [[false, 'saida_invalida'], [true, undefined]])
  assert.match(JSON.stringify(fake.pedidos[1]?.mensagens), /JSON/i)
  assert.match(JSON.stringify(fake.pedidos[1]?.mensagens), /campos fora do esquema/i)
  assert.doesNotMatch(JSON.stringify(fake.pedidos[1]?.mensagens), /resposta_privada/)
})

Deno.test('após dois JSON inválidos devolve erro estável sem terceira chamada', async () => {
  const { fake, executar, reservas, adiamentos } = cenario()
  fake.json.push({}, {}, auditoria)
  await assert.rejects(executar(), ErroDeSaidaInvalida)
  assert.equal(reservas.length, 2)
  assert.equal(adiamentos.length, 0)
})

Deno.test('429 grava bloqueio absoluto e devolve a tarefa à fila', async () => {
  const { fake, executar, registros, adiamentos } = cenario()
  const ate = new Date(agora + 600_000)
  fake.json.push(new ErroDeCota(ate))
  assert.deepEqual(await executar(), { status: 'adiada', ate: ate.toISOString() })
  assert.equal(registros[0]?.bloquearAte, ate.toISOString())
  assert.equal(registros[0]?.status, 429)
  assert.deepEqual(adiamentos, [[42, ate.toISOString()]])
})

Deno.test('cota esgotada adia até a próxima disponibilidade sem chamar IA', async () => {
  const { fake, executar, banco, registros, adiamentos } = cenario()
  banco.reservarCota = () => Promise.resolve(false)
  assert.equal((await executar()).status, 'adiada')
  assert.deepEqual(adiamentos, [[42, '2026-01-02T00:00:00.000Z']])
  assert.equal(registros.length, 0)
  assert.equal(fake.chamadas.length, 0)
})

Deno.test('erro transitório reserva e tenta outro modelo', async () => {
  const { fake, executar, registros } = cenario()
  fake.json.push(new ErroDeProvedor('http_provedor', 503, true), auditoria)
  assert.equal((await executar()).status, 'ok')
  assert.deepEqual(fake.chamadas, [alibaba.id, google.id])
  assert.equal(registros[0]?.entrada, 4500)
  assert.equal(registros[0]?.status, 503)
})
