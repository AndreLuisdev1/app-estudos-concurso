import assert from 'node:assert/strict'
import { ErroDeCota } from '../_shared/provedores/provedores.ts'
import { FakeAdapter } from '../_shared/provedores/fake.ts'
import { criarHandler, type BancoReposicao, type Sugestao, type Tarefa } from './handler.ts'
import { promptGerador } from './prompt.ts'

const texto = 'A caixa de demonstração é identificada pela cor azul.'
const saida = {
  status: 'ok',
  questao: {
    enunciado: 'Qual cor identifica a caixa de demonstração?',
    alternativas: [{ letra: 'A', texto: 'Azul' }, { letra: 'B', texto: 'Verde' }],
    gabarito: 'A',
    justificativa: 'O manual fictício identifica a caixa de demonstração pela cor azul.',
    por_que_as_outras_estao_erradas: [{ letra: 'B', motivo: 'A fonte informa a cor azul.' }],
  },
  citacoes: [{ trecho_id: 1, citacao: texto, sustenta: 'A' }],
}

function cenario() {
  const provedores = new FakeAdapter()
  const tarefa: Tarefa = { id: 1, etapa: 'recuperacao', estado: {} }
  const pendencias: Sugestao[] = []
  const descartes: string[] = []
  const adiamentos: string[] = []
  const banco: BancoReposicao = {
    reivindicar: async () => tarefa,
    contexto: async () => ({
      formato: 'multipla_escolha', num_alternativas: 2, tokens: 7000,
      trechos: [{ id: 1, material_id: 'ficticio', pagina_inicio: 1, pagina_fim: 2, texto }],
      exemplos_base: [{ enunciado: 'Exemplo aprovado da base.' }],
      exemplos_oficiais: [{ enunciado: 'Exemplo de estilo do caderno fictício.' }],
    }),
    paginas: async () => [{ pagina: 1, texto: 'Outra página.' }, { pagina: 2, texto }],
    salvarSugestao: async (_, sugestao) => {
      tarefa.etapa = 'verificacao'
      tarefa.estado.sugestao = sugestao
    },
    gravarPendencia: async (_, sugestao) => { pendencias.push(sugestao) },
    descartar: async (_, motivo) => { descartes.push(motivo) },
    escolherModelo: async () => ({ id: 'teste', provedor: 'fake', familia: 'fake', modelo: 'fake' }),
    reservarCota: async () => true,
    registrarExecucao: async () => {},
    proximaCota: async () => null,
    adiarTarefa: async (_, ate) => { adiamentos.push(ate) },
  }
  const handler = criarHandler('cron-ficticio', () => ({ banco, provedores }))
  function chamar() {
    return handler(new Request('https://exemplo.test', { method: 'POST', headers: { 'x-cron-secret': 'cron-ficticio' } }))
  }
  return { banco, provedores, pendencias, descartes, adiamentos, chamar }
}

Deno.test('envia exemplos, adia o 429 e grava a sugestão para revisão na retomada', async () => {
  const { chamar, provedores, pendencias, adiamentos } = cenario()
  const retorno = new Date('2099-01-01T00:00:00Z')
  provedores.json.push(new ErroDeCota(retorno), saida)
  assert.equal((await chamar()).status, 200)
  assert.deepEqual(adiamentos, [retorno.toISOString()])
  assert.equal(pendencias.length, 0)
  assert.equal((await chamar()).status, 200)
  assert.match(provedores.pedidos[1]!.mensagens[1]!.conteudo, /Exemplo aprovado da base/)
  assert.match(provedores.pedidos[1]!.mensagens[1]!.conteudo, /Exemplo de estilo/)
  assert.equal(pendencias[0]?.citacoes[0]?.pagina, 2)
  const questao = pendencias[0]!.questao
  assert.equal(questao.alternativas.find(a => a.letra === questao.gabarito)?.texto, 'Azul')
})

Deno.test('retoma da sugestão salva sem chamar outro modelo', async () => {
  const { chamar, banco, provedores, pendencias } = cenario()
  const gravar = banco.gravarPendencia
  banco.gravarPendencia = async () => { throw new Error('falha simulada no banco') }
  provedores.json.push(saida)
  assert.equal((await chamar()).status, 500)
  banco.gravarPendencia = gravar
  assert.equal((await chamar()).status, 200)
  assert.equal(provedores.chamadas.length, 1)
  assert.equal(pendencias.length, 1)
})

Deno.test('descarta citação inventada e responde sem trabalho com fila vazia', async () => {
  const { chamar, banco, provedores, pendencias, descartes } = cenario()
  provedores.json.push({ ...saida, citacoes: [{ trecho_id: 1, citacao: 'Esta citação não consta no material.', sustenta: 'A' }] })
  assert.equal((await chamar()).status, 200)
  assert.equal(descartes.length, 1)
  assert.equal(pendencias.length, 0)
  banco.reivindicar = async () => null
  assert.deepEqual(await (await chamar()).json(), { tarefas_processadas: 0 })
  assert.equal(provedores.chamadas.length, 1)
})

Deno.test('valida cabeçalho do cron antes de criar o cliente', async () => {
  const handler = criarHandler('cron-ficticio', () => { throw new Error('Não deveria criar o cliente.') })
  assert.equal((await handler(new Request('https://exemplo.test', { method: 'POST' }))).status, 401)
})

Deno.test('prompt gerador empacotado corresponde à versão mantida no projeto', async () => {
  const fonte = await Deno.readTextFile(new URL('../../../prompts/gerador.md', import.meta.url))
  assert.equal(promptGerador, fonte.replaceAll('\r\n', '\n'))
})
