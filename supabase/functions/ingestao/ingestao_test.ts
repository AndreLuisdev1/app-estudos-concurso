import assert from 'node:assert/strict'
import { FakeAdapter } from '../_shared/provedores/fake.ts'
import { ErroDeCota, ErroDeProvedor } from '../_shared/provedores/provedores.ts'
import { criarHandler, type BancoIngestao, type Dependencias, type Material, type StatusIngestao } from './handler.ts'

const AGORA = Date.UTC(2026, 0, 1)
const SEGREDO = 'segredo-ficticio'
const OCR = { id: 'gemini:ficticio', modelo: 'ficticio', provedor: 'gemini', familia: 'google' }
const EMBEDDING = { id: 'cloudflare:ficticio', modelo: 'ficticio', provedor: 'cloudflare', familia: 'baai' }
const vetor = Array.from({ length: 1024 }, () => 0.5)

function cenario() {
  const material = { id: 'material-ficticio', tipo: 'livro', bloqueado_ate: null, tentativas: 0 }
  const estado: { status: StatusIngestao | 'pronto' | 'erro'; erro?: string; vetores: number; precisaOcr: boolean } = {
    status: 'ocr_pendente', vetores: 0, precisaOcr: true,
  }
  const eventos: unknown[][] = []
  const fake = new FakeAdapter()
  const banco: BancoIngestao = {
    reivindicar(status) {
      if (estado.status !== status || (material.bloqueado_ate && Date.parse(material.bloqueado_ate) > AGORA)) return Promise.resolve(null)
      const lease = new Date(AGORA + 170_000).toISOString()
      material.tentativas++
      Object.assign(material, { bloqueado_ate: lease })
      return Promise.resolve({ ...material, bloqueado_ate: lease, status })
    },
    liberar(_material, ate, tentativas) {
      Object.assign(material, { bloqueado_ate: ate, tentativas })
      eventos.push(['liberar', ate, tentativas])
      return Promise.resolve()
    },
    listarOcr(_material, limite) {
      eventos.push(['limite-ocr', limite])
      return Promise.resolve(estado.precisaOcr ? [1] : [])
    },
    baixarImagem(caminho) {
      eventos.push(['baixar', caminho])
      return Promise.resolve(new Uint8Array([1, 2, 3]))
    },
    salvarOcr(_material, pagina, texto) {
      eventos.push(['ocr', pagina, texto])
      estado.precisaOcr = false
      estado.status = 'fatiamento_pendente'
      Object.assign(material, { bloqueado_ate: null, tentativas: 0 })
      return Promise.resolve()
    },
    apagarImagem(caminho) {
      assert.equal(estado.precisaOcr, false)
      eventos.push(['apagar', caminho])
      return Promise.resolve()
    },
    listarPaginas() {
      return Promise.resolve([{ pagina: 1, texto: 'Texto fictício de uma página.' }])
    },
    salvarTrechos(_material, trechos) {
      eventos.push(['trechos', trechos])
      estado.status = 'embeddings_pendentes'
      Object.assign(material, { bloqueado_ate: null, tentativas: 0 })
      return Promise.resolve()
    },
    listarTrechos(_material, limite) {
      eventos.push(['limite-embedding', limite])
      return Promise.resolve([{ id: 1, texto: 'Texto fictício de uma página.', tokens_aprox: 8 }])
    },
    salvarVetores(_material, modelo, vetores) {
      eventos.push(['vetores', modelo, vetores[0]?.embedding])
      estado.vetores = vetores.length
      estado.status = 'pronto'
      return Promise.resolve()
    },
    marcarErro(_material, codigo) {
      estado.status = 'erro'
      estado.erro = codigo
      return Promise.resolve()
    },
    escolherModelo(etapa) {
      return Promise.resolve(etapa === 'ocr' ? OCR : EMBEDDING)
    },
    reservarCota(modelo, tokens) {
      eventos.push(['reserva', modelo, tokens])
      return Promise.resolve(true)
    },
    registrarExecucao(registro) {
      eventos.push(['execucao', registro])
      return Promise.resolve()
    },
    proximaCota() {
      return Promise.resolve(null)
    },
  }
  const deps: Dependencias = { banco, provedores: fake, agora: () => AGORA }
  const handler = criarHandler(SEGREDO, () => deps)
  const chamar = (segredo = SEGREDO) => handler(new Request('http://localhost', {
    method: 'POST', headers: { 'x-cron-secret': segredo },
  }))
  return { fake, banco, deps, handler, chamar, estado, material, eventos }
}

Deno.test('sem cabeçalho ou com segredo inválido responde 401 antes de criar o cliente', async () => {
  const handler = criarHandler(SEGREDO, () => { throw new Error('Não deve criar cliente') })
  assert.equal((await handler(new Request('http://localhost', { method: 'POST' }))).status, 401)
  assert.equal((await handler(new Request('http://localhost', {
    method: 'POST', headers: { 'x-cron-secret': 'incorreto' },
  }))).status, 401)
})

Deno.test('processa OCR, fatiamento e embeddings até pronto com FakeAdapter', async () => {
  const { fake, chamar, estado, eventos } = cenario()
  fake.ocr.push('Texto fictício de uma página.')
  fake.embeddings.push([vetor])
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'pronto')
  assert.equal(estado.vetores, 1)
  assert.equal(fake.chamadas.length, 2)
  assert.deepEqual(eventos.filter(([nome]) => nome === 'baixar' || nome === 'apagar'), [
    ['baixar', 'material-ficticio/1.jpg'], ['apagar', 'material-ficticio/1.jpg'],
  ])
  assert.deepEqual(eventos.find(([nome]) => nome === 'limite-ocr'), ['limite-ocr', 8])
  assert.deepEqual(eventos.find(([nome]) => nome === 'limite-embedding'), ['limite-embedding', 50])
  assert.ok(eventos.find(([nome, modelo]) => nome === 'vetores' && modelo === EMBEDDING.id))
})

Deno.test('429 com Retry-After adia o material e o provedor sem gastar tentativa nem apagar a imagem', async () => {
  const { fake, chamar, material, estado, eventos } = cenario()
  const ate = new Date(AGORA + 240_000)
  fake.ocr.push(new ErroDeCota(ate))
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'ocr_pendente')
  assert.equal(material.tentativas, 0)
  assert.equal(material.bloqueado_ate, ate.toISOString())
  assert.deepEqual(eventos.find(([nome]) => nome === 'execucao')?.[1], {
    modelo: OCR.id, etapa: 'ocr', material: material.id, estimados: 8192, entrada: 8192,
    saida: 0, latencia: 0, status: 429, sucesso: false, erro: 'cota', bloquearAte: ate.toISOString(),
  })
  assert.equal(eventos.some(([nome]) => nome === 'apagar' || nome === 'ocr'), false)
  await chamar()
  assert.equal(fake.chamadas.length, 1)
})

Deno.test('OCR incompleto é tentado uma vez de novo com outra reserva antes de salvar', async () => {
  const { fake, chamar, estado, eventos } = cenario()
  fake.ocr.push(new ErroDeProvedor('ocr_resposta_invalida', 200), 'Texto fictício completo.')
  fake.embeddings.push([vetor])
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'pronto')
  assert.equal(eventos.filter(([nome, modelo]) => nome === 'reserva' && modelo === OCR.id).length, 2)
  assert.deepEqual(eventos.filter(([nome]) => nome === 'ocr'), [['ocr', 1, 'Texto fictício completo.']])
})

Deno.test('duas respostas incompletas mantêm a página e a imagem pendentes para recuperação', async () => {
  const { fake, chamar, estado, eventos } = cenario()
  fake.ocr.push(new ErroDeProvedor('ocr_resposta_invalida', 200), new ErroDeProvedor('ocr_resposta_invalida', 200))
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'erro')
  assert.equal(estado.erro, 'ocr_resposta_invalida')
  assert.equal(estado.precisaOcr, true)
  assert.equal(fake.chamadas.length, 2)
  assert.equal(eventos.some(([nome]) => nome === 'ocr' || nome === 'apagar'), false)
})

Deno.test('página sem texto é gravada vazia somente quando o provedor confirma o marcador do prompt', async () => {
  const confirmada = cenario()
  confirmada.fake.ocr.push(' [SEM TEXTO]\n')
  confirmada.fake.embeddings.push([vetor])
  assert.equal((await confirmada.chamar()).status, 200)
  assert.equal(confirmada.estado.status, 'pronto')
  assert.deepEqual(confirmada.eventos.find(([nome]) => nome === 'ocr'), ['ocr', 1, ''])

  const semResposta = cenario()
  semResposta.fake.ocr.push(' ')
  assert.equal((await semResposta.chamar()).status, 200)
  assert.equal(semResposta.estado.erro, 'ocr_sem_texto')
  assert.equal(semResposta.estado.precisaOcr, true)
  assert.equal(semResposta.eventos.some(([nome]) => nome === 'ocr' || nome === 'apagar'), false)
})

Deno.test('reserva negada adia antes de chamar o provedor', async () => {
  const { fake, chamar, material, banco, estado } = cenario()
  banco.reservarCota = () => Promise.resolve(false)
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'ocr_pendente')
  assert.equal(material.tentativas, 0)
  assert.equal(fake.chamadas.length, 0)
})

Deno.test('vetor inválido marca erro sem gravar resultado parcial', async () => {
  const { fake, chamar, estado } = cenario()
  estado.status = 'embeddings_pendentes'
  fake.embeddings.push([[1, 2]])
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'erro')
  assert.equal(estado.erro, 'vetores_invalidos')
  assert.equal(estado.vetores, 0)
})

Deno.test('falha ao remover imagem preserva o OCR salvo e permite seguir para embeddings', async () => {
  const { fake, chamar, banco, estado } = cenario()
  banco.apagarImagem = () => Promise.reject(new Error('falha fictícia no Storage'))
  fake.ocr.push('Texto fictício de uma página.')
  fake.embeddings.push([vetor])
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'pronto')
})

Deno.test('um lote parcial libera a concessão e zera o contador de tentativas', async () => {
  const { fake, chamar, banco, estado, material } = cenario()
  estado.status = 'embeddings_pendentes'
  banco.salvarVetores = (_material: Material) => Promise.resolve()
  fake.embeddings.push([vetor])
  assert.equal((await chamar()).status, 200)
  assert.equal(estado.status, 'embeddings_pendentes')
  assert.equal(material.bloqueado_ate, null)
  assert.equal(material.tentativas, 0)
})

Deno.test('cancelamento libera a concessão sem chamar IA nem gastar tentativa', async () => {
  const { fake, handler, estado, banco, material } = cenario()
  const cancelar = new AbortController()
  banco.listarOcr = () => {
    cancelar.abort()
    return Promise.resolve([1])
  }
  const resposta = await handler(new Request('http://localhost', {
    method: 'POST', headers: { 'x-cron-secret': SEGREDO }, signal: cancelar.signal,
  }))
  assert.equal(resposta.status, 200)
  assert.equal(fake.chamadas.length, 0)
  assert.equal(estado.status, 'ocr_pendente')
  assert.equal(material.bloqueado_ate, null)
  assert.equal(material.tentativas, 0)
})
