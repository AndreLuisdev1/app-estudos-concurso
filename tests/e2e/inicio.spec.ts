import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { gerarPdf } from '../fixtures/pdf'

interface Conta {
  email: string
  papel?: 'estudante' | 'admin'
}

interface Mensagem {
  ID: string
  To: { Address: string }[]
}

const rotaId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
let estudante: Conta, admin: Conta, semPerfil: Conta

test.beforeAll(async ({ request }, dados) => {
  test.setTimeout(180_000)
  const { ESTUDOS_E2E_STACK, ESTUDOS_E2E_API, ESTUDOS_E2E_CHAVE_ADMIN, ESTUDOS_E2E_EMAIL } = process.env
  if (!ESTUDOS_E2E_STACK?.startsWith('estudos-e2e-') || !ESTUDOS_E2E_API || !ESTUDOS_E2E_CHAVE_ADMIN || !ESTUDOS_E2E_EMAIL) {
    throw new Error('Inicie a suíte com npm run test:e2e.')
  }
  await expect(await request.get(new URL('/api/v1/messages', ESTUDOS_E2E_EMAIL).href)).toBeOK()

  const supabase = createClient(ESTUDOS_E2E_API, ESTUDOS_E2E_CHAVE_ADMIN, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const provas = await supabase.from('provas').select('id', { count: 'exact', head: true })
  if (provas.error) throw new Error('Não foi possível conferir a base de estudo.', { cause: provas.error })
  if (dados.project.name === 'vazio') {
    expect(provas.count).toBe(0)
  }
  else if (provas.count === 0) {
    execFileSync('docker', [
      'exec', '-i', 'supabase_db_' + ESTUDOS_E2E_STACK,
      'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-',
    ], { input: readFileSync(new URL('../../supabase/seed-dev.sql', import.meta.url)), timeout: 90_000 })
  }
  const sufixo = randomUUID().slice(0, 8)
  estudante = { email: 'estudante-' + sufixo + '@exemplo.test', papel: 'estudante' }
  admin = { email: 'admin-' + sufixo + '@exemplo.test', papel: 'admin' }
  semPerfil = { email: 'sem-perfil-' + sufixo + '@exemplo.test' }

  for (const conta of [estudante, admin, semPerfil]) await criarConta(supabase, conta)
})

async function criarConta(supabase: SupabaseClient, conta: Conta) {
  const { data, error } = await supabase.auth.admin.createUser({ email: conta.email, email_confirm: true })
  if (error) throw new Error('Não foi possível criar a conta fictícia.', { cause: error })
  if (conta.papel) {
    const resultado = await supabase.from('perfis').insert({ id: data.user.id, nome: conta.papel, papel: conta.papel })
    if (resultado.error) throw new Error('Não foi possível criar o perfil fictício.', { cause: resultado.error })
  }
  return data.user.id
}

function acompanharErros(page: Page, esperado?: (mensagem: ConsoleMessage) => boolean) {
  const erros: string[] = []
  page.on('pageerror', (erro) => erros.push(erro.message))
  page.on('console', (mensagem) => {
    if (!esperado?.(mensagem) && (mensagem.type() === 'error' || /hydration|NUXT_E4011/i.test(mensagem.text()))) erros.push(mensagem.text())
  })
  return erros
}

async function entrar(page: Page, conta: Conta) {
  const caixa = process.env.ESTUDOS_E2E_EMAIL
  if (!caixa) throw new Error('Caixa de e-mail local indisponível.')

  await page.goto('/login')
  await page.getByLabel('E-mail').fill(conta.email)
  await page.getByRole('button', { name: 'Enviar link de acesso' }).click()
  await expect(page.getByText(/Se o e-mail estiver cadastrado/)).toBeVisible()

  let id: string | undefined
  await expect.poll(async () => {
    const resposta = await fetch(new URL('/api/v1/messages', caixa))
    const { messages } = await resposta.json() as { messages: Mensagem[] }
    id = messages.find(mensagem => mensagem.To.some(destino => destino.Address === conta.email))?.ID
    return Boolean(id)
  }).toBe(true)

  const resposta = await fetch(new URL('/api/v1/message/' + id, caixa))
  const { HTML, Text } = await resposta.json() as { HTML: string, Text: string }
  const link = HTML.match(/href="([^"]+\/auth\/v1\/verify[^"]+)"/i)?.[1]
    ?? Text.match(/https?:\/\/\S+\/auth\/v1\/verify\S+/i)?.[0]
  if (!link) throw new Error('O e-mail não contém um link de acesso.')
  const destino = new URL(link.replaceAll('&amp;', '&'))
  expect(destino.origin).toBe(process.env.ESTUDOS_E2E_API)
  await page.goto(destino.href)
}

async function verificarTela(page: Page) {
  const largura = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(largura).toBeLessThanOrEqual(page.viewportSize()!.width)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter(({ impact }) => impact === 'critical' || impact === 'serious')).toEqual([])
}

test('o visitante é encaminhado para um login acessível', async ({ page }) => {
  const erros = acompanharErros(page)
  await page.goto('/questoes')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Entre para estudar' })).toBeVisible()
  await verificarTela(page)
  expect(erros).toEqual([])
})

test('o app é instalável e abre sem rede em um dispositivo sem pacote', async ({ page, context }) => {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Entre para estudar' })).toBeVisible()
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  const sessao = await context.newCDPSession(page)
  const { installabilityErrors } = await sessao.send('Page.getInstallabilityErrors')
  expect(installabilityErrors).toEqual([])
  await sessao.detach()
  await context.setOffline(true)
  await page.goto('/estudo-offline')
  await expect(page.getByRole('heading', { name: 'Estudo offline', exact: true })).toBeVisible()
  await expect(page.getByText('Entre na sua conta com conexão para estudar offline.')).toBeVisible()
  await verificarTela(page)
})

test('a estudante navega por todas as rotas permitidas e encerra a sessão', async ({ page }, dados) => {
  const erros = acompanharErros(page)
  await entrar(page, estudante)
  await expect(page).toHaveURL(/\/questoes$/)
  await expect(page.getByRole('navigation', { name: 'Abas de estudo' }).getByRole('link')).toHaveCount(3)
  await expect(page.getByRole('link', { name: 'Administração' })).toHaveCount(0)

  const provas = dados.project.name === 'com-dados'
  const rotas = [
    ['/questoes', 'Questões', 'Aguardando os materiais.'],
    ['/materiais', 'Materiais', 'Nenhum material ainda.'],
    ['/materiais/' + rotaId, 'Material', 'Material não encontrado.'],
    ['/questoes/' + rotaId, 'Questão', 'Questão não encontrada.'],
    ['/graficos', 'Gráficos', 'Responda algumas questões para ver seu desempenho.'],
    ['/conquistas', 'Conquistas', 'Novata'],
  ]
  for (const [rota, titulo, mensagem] of rotas) {
    await page.goto(rota!)
    await expect(page.getByRole('heading', { name: titulo!, level: 1 })).toBeVisible()
    await expect(page.getByText(provas ? mensagem! : 'Ainda não há prova configurada.')).toBeVisible()
    await verificarTela(page)
  }
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/questoes$/)
  await page.goto('/admin/onboarding')
  await expect(page).toHaveURL(/\/questoes$/)
  await page.goto(`/admin/revisao/${rotaId}`)
  await expect(page).toHaveURL(/\/questoes$/)
  if (provas) {
    await page.getByRole('button', { name: 'Treino' }).click()
    await expect(page.getByText('Nada para revisar.')).toBeVisible()
    await page.getByRole('button', { name: 'Prova real' }).click()
    await expect(page.getByText('Ainda não há provas anteriores.')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#322047')
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/)
  const titulo = page.getByRole('heading', { name: 'Questões', exact: true })
  await expect(titulo).toBeVisible()
  const cores = await titulo.evaluate((elemento) => {
    const raiz = getComputedStyle(document.documentElement)
    return { esquema: raiz.colorScheme, titulo: getComputedStyle(elemento).color, raiz: raiz.color }
  })
  expect(cores.esquema).toBe('dark')
  expect(cores.titulo).toBe(cores.raiz)
  await verificarTela(page)
  await page.getByRole('button', { name: 'Sair' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Entre para estudar' })).toBeVisible()
  expect(erros).toEqual([])
})

test('a conta sem perfil não lê dados de estudo', async ({ page }) => {
  const erros = acompanharErros(page)
  const leituras: string[] = []
  page.on('request', (req) => {
    const caminho = new URL(req.url()).pathname
    if (caminho.startsWith('/rest/v1/') && caminho !== '/rest/v1/perfis') leituras.push(caminho)
  })
  await entrar(page, semPerfil)
  await expect(page.getByRole('heading', { name: 'Acesso não liberado' })).toBeVisible()
  await page.goto('/materiais')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: 'Acesso não liberado' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Abas de estudo' })).toHaveCount(0)
  await verificarTela(page)
  expect(leituras).toEqual([])
  expect(erros).toEqual([])
})

test('o admin vê o onboarding e acessa a administração quando há prova', async ({ page }, dados) => {
  const erros = acompanharErros(page)
  await entrar(page, admin)
  await expect(page.getByRole('link', { name: 'Administração' })).toBeVisible()
  await page.getByRole('link', { name: 'Administração' }).click()
  if (dados.project.name === 'vazio') {
    await expect(page).toHaveURL(/\/admin\/onboarding$/)
    await expect(page.getByRole('heading', { name: 'Criar a prova' })).toBeVisible()
  }
  else {
    await expect(page.getByText('Nenhum lote importado.')).toBeVisible()
    await verificarTela(page)
    await page.getByRole('link', { name: 'Configurar prova' }).click()
    await expect(page.getByRole('heading', { name: 'Enviar materiais' })).toBeVisible()
    await page.getByRole('link', { name: 'Materiais', exact: true }).click()
    await expect(page.getByText(/MB livres estimados/)).toBeVisible()
    await expect(page.getByRole('progressbar', { name: 'Espaço de arquivos usado no projeto' })).toBeVisible()
    await page.screenshot({ path: dados.outputPath('materiais-espaco.png'), fullPage: true })
  }
  await verificarTela(page)
  expect(erros).toEqual([])
})

test('o admin importa, corrige e aprova uma gerada e revisa o caderno oficial', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'A revisão usa o edital fictício.')
  test.setTimeout(120_000)
  const supabase = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: prova } = await supabase.from('provas').select('id').eq('nome', 'Prova de exemplo').single()
  expect(prova).not.toBeNull()
  const caderno = randomUUID()
  const lote = randomUUID()
  const marca = randomUUID().slice(0, 8)
  const contaRevisao = { email: `revisao-${marca}@exemplo.test`, papel: 'admin' } as const
  const idRevisor = await criarConta(supabase, contaRevisao)
  const sha = lote.replaceAll('-', '').repeat(2)
  const citacao = 'O texto fictício confirma que o material de referência está na primeira página.'
  const alternativas = ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: `Opção ${letra}` }))

  try {
    const material = await supabase.from('materiais').insert({ id: caderno, prova_id: prova!.id, criado_por: idRevisor,
      tipo: 'prova_anterior', status: 'pronto', titulo: `Caderno de revisão ${marca}`, banca: 'Banca fictícia', sha256: sha, total_paginas: 1, gabarito_oficial: { 1: 'A' } })
    expect(material.error).toBeNull()
    expect((await supabase.from('paginas_material').insert({ material_id: caderno, pagina: 1, texto: citacao, origem: 'pdf_texto' })).error).toBeNull()
    expect((await supabase.rpc('inserir_questoes_oficiais', { p_material: caderno,
      p_questoes: [{ numero: 1, assunto_codigo: '1', enunciado: `Questão oficial fictícia ${marca}`, alternativas }] })).data).toBe(1)

    const erros = acompanharErros(page)
    await page.setViewportSize({ width: 360, height: 800 })
    await entrar(page, contaRevisao)
    await page.getByRole('link', { name: 'Administração' }).click()
    await expect(page.getByText('Nenhum lote importado.')).toBeVisible()
    await page.getByLabel('Arquivo JSON do lote').setInputFiles({ name: 'lote.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      versao: 1, lote, questoes: [{ assunto: '1', enunciado: `Questão importada para revisão ${marca}`, alternativas, gabarito: 'A',
        justificativa: 'A alternativa A é sustentada pelo trecho fictício do material.', citacoes: [{ material_sha256: sha, pagina: 1, citacao }] }],
    })) })
    await page.getByRole('button', { name: 'Importar lote' }).click()
    await expect(page.getByText('Item 1 · Importada')).toBeVisible()
    await page.getByRole('button', { name: 'Importar lote' }).click()
    await expect(page.getByText('Item 1 · Já importada')).toBeVisible()
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('admin-360.png') })

    await page.getByRole('link', { name: `Questão importada para revisão ${marca}` }).click()
    await expect(page.getByText(citacao, { exact: true }).first()).toBeVisible()
    await page.getByLabel('Enunciado').fill(`Enunciado corrigido para aprovação ${marca}`)
    await page.getByRole('button', { name: 'Salvar correções' }).click()
    await expect(page.getByText('Correções salvas.')).toBeVisible()
    await verificarTela(page)
    await page.getByRole('button', { name: 'Aprovar questão' }).click()
    await expect(page.getByText('Questão aprovada.')).toBeVisible()
    const revisada = await supabase.from('questoes').select('enunciado,status').eq('lote_importacao', lote).single()
    expect(revisada.data).toEqual({ enunciado: `Enunciado corrigido para aprovação ${marca}`, status: 'aprovada' })

    await page.getByRole('link', { name: 'Voltar ao painel' }).click()
    await page.getByRole('link', { name: `Questão oficial fictícia ${marca}` }).click()
    await expect(page.getByText('Gabarito do caderno: A')).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 800 })
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('revisao-1280.png') })
    await page.getByRole('button', { name: 'Aprovar questão' }).click()
    await expect(page.getByText('Questão aprovada.')).toBeVisible()
    const { data: assunto } = await supabase.from('assuntos').select('id').eq('prova_id', prova!.id).eq('codigo', '1').single()
    const exemplos = () => supabase.rpc('exemplos_estilo', { p_prova: prova!.id, p_assunto: assunto!.id, p_n: 100 })
    expect((await exemplos()).data).toEqual(expect.arrayContaining([expect.objectContaining({ enunciado: `Questão oficial fictícia ${marca}` })]))

    await page.getByRole('link', { name: 'Voltar ao painel' }).click()
    await expect(page.getByText('Banca fictícia (provisório)')).toBeVisible()
    await expect(page.getByText('Comparação de estilo')).toBeVisible()
    await page.getByLabel(`Usar Caderno de revisão ${marca} como referência`).uncheck()
    await expect(page.getByText('Referência de estilo atualizada.')).toBeVisible()
    await expect(page.getByText('Sem exemplos da banca — qualidade de estilo reduzida.')).toBeVisible()
    expect((await exemplos()).data).not.toEqual(expect.arrayContaining([expect.objectContaining({ enunciado: `Questão oficial fictícia ${marca}` })]))
    expect(erros).toEqual([])
  }
  finally {
    await supabase.from('questoes').delete().eq('lote_importacao', lote)
    await supabase.from('questoes').delete().eq('material_id', caderno)
    await supabase.from('materiais').delete().eq('id', caderno)
    await supabase.auth.admin.deleteUser(idRevisor)
  }
})

test('o curador ativa a prova e avança para materiais depois de importar e editar o edital', async ({ page, browser }, dados) => {
  test.skip(dados.project.name !== 'vazio', 'O fluxo começa com o banco sem prova.')
  test.setTimeout(120_000)
  const api = process.env.ESTUDOS_E2E_API!
  const supabase = createClient(api, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const sufixo = randomUUID().slice(0, 8)
  const contaAdmin = { email: 'curador-' + sufixo + '@exemplo.test', papel: 'admin' } as const
  const contaEstudante = { email: 'teste-estudante-' + sufixo + '@exemplo.test', papel: 'estudante' } as const
  const nomeProva = 'Prova fictícia ' + sufixo
  const { baseURL, viewport, isMobile, hasTouch, reducedMotion } = dados.project.use
  const contextoEstudante = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, reducedMotion })
  const estudantePage = await contextoEstudante.newPage()
  const erros = acompanharErros(page)
  const errosEstudante = acompanharErros(estudantePage)
  const usuarios: string[] = []

  try {
    usuarios.push(await criarConta(supabase, contaAdmin))
    usuarios.push(await criarConta(supabase, contaEstudante))
    await entrar(page, contaAdmin)
    await expect(page).toHaveURL(/\/admin\/onboarding$/)
    await page.getByRole('button', { name: 'Criar rascunho' }).waitFor()
    await page.getByLabel('Nome da prova').fill(nomeProva)
    await page.getByRole('button', { name: 'Criar rascunho' }).click()
    await expect(page.getByRole('heading', { name: 'Ativar a prova' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Ativar a prova' })).toBeVisible()

    const { data: prova, error } = await supabase.from('provas').select('id,ativa,data_prova').eq('nome', nomeProva).single()
    expect(error).toBeNull()
    expect(prova).toMatchObject({ ativa: false, data_prova: null })

    await entrar(estudantePage, contaEstudante)
    await expect(estudantePage.getByText('Ainda não há prova configurada.')).toBeVisible()
    await page.getByRole('button', { name: 'Ativar prova' }).click()
    await expect(page.getByRole('heading', { name: 'Importar o edital' })).toBeVisible()
    await estudantePage.reload()
    await expect(estudantePage.getByText('O edital ainda não foi cadastrado.')).toBeVisible()

    const token = await estudantePage.evaluate(() => {
      const chave = Object.keys(localStorage).find(nome => nome.startsWith('sb-') && nome.endsWith('-auth-token'))
      return chave ? (JSON.parse(localStorage.getItem(chave)!) as { access_token: string }).access_token : null
    })
    expect(Boolean(token)).toBe(true)
    const proibido = await estudantePage.request.post(new URL('/rest/v1/rpc/importar_edital', api).href, {
      headers: { apikey: process.env.ESTUDOS_E2E_CHAVE_PUBLICA!, Authorization: 'Bearer ' + token },
      data: { p_prova: prova!.id, p_assuntos: [{ codigo: '1', nome: 'Assunto fictício' }] },
    })
    expect(proibido.status()).toBe(403)
    expect((await proibido.json()).code).toBe('42501')

    await page.getByLabel('JSON do edital', { exact: true }).fill('[{"codigo":"1","nome":"Pai","filhos":[{"codigo":"2","nome":"Filho"}]}]')
    await page.getByRole('button', { name: 'Pré-visualizar JSON' }).click()
    await expect(page.getByRole('alert')).toHaveText('O código 2 deve começar com 1.')

    const exemplo = readFileSync(new URL('../../exemplos/edital-importacao.exemplo.json', import.meta.url))
    await page.getByLabel('Arquivo JSON do edital').setInputFiles({ name: 'edital.exemplo.json', mimeType: 'application/json', buffer: exemplo })
    const previa = page.getByRole('region', { name: 'Prévia da árvore de assuntos' })
    await expect(previa.getByText('3.1 · Classificação de documentos')).toBeVisible()
    await previa.getByRole('button', { name: 'Editar assunto 3.1', exact: true }).click()
    await page.getByLabel('Nome do assunto').fill('Classificação e arquivo')
    await page.getByRole('button', { name: 'Atualizar assunto' }).click()
    await page.getByLabel('Assunto pai').selectOption('4')
    await page.getByLabel('Código do assunto').fill('4.1')
    await page.getByLabel('Nome do assunto').fill('Clareza da comunicação')
    await page.getByRole('button', { name: 'Adicionar assunto' }).click()
    await expect(previa.getByText('3.1 · Classificação e arquivo')).toBeVisible()
    await expect(previa.getByText('4.1 · Clareza da comunicação')).toBeVisible()
    await verificarTela(page)
    await page.getByRole('button', { name: 'Salvar edital' }).click()
    await expect(page.getByRole('heading', { name: 'Enviar materiais' })).toBeVisible()

    await page.getByRole('button', { name: /2\. Edital/ }).click()
    await expect(page.getByText('4.1 · Clareza da comunicação')).toBeVisible()
    await estudantePage.reload()
    await expect(estudantePage.getByText('Aguardando os materiais.')).toBeVisible()
    expect(erros).toEqual([])
    expect(errosEstudante).toEqual([])
  }
  finally {
    await contextoEstudante.close()
    await supabase.from('provas').delete().eq('nome', nomeProva).throwOnError()
    for (const id of usuarios) {
      const { error } = await supabase.auth.admin.deleteUser(id)
      expect(error).toBeNull()
    }
  }
})

function pdfDeTeste() {
  return Buffer.from(gerarPdf(['texto']))
}

test('Prova real preserva a página original no pacote e sincroniza a resposta offline', async ({ page, context }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'A questão usa a prova fictícia.')
  test.setTimeout(120_000)
  const banco = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const material = randomUUID()
  const questao = randomUUID()
  const conta = { email: `caderno-${material.slice(0, 8)}@exemplo.test`, papel: 'estudante' } as const
  const { data: prova } = await banco.from('provas').select('id').eq('nome', 'Prova de exemplo').single().throwOnError()
  const { data: assunto } = await banco.from('assuntos').select('id').eq('prova_id', prova!.id).eq('codigo', '1').single().throwOnError()
  const { data: revisor } = await banco.from('perfis').select('id').eq('papel', 'admin').limit(1).single().throwOnError()
  const caminho = `${prova!.id}/${material}.pdf`
  const arquivos = banco.storage.from('materiais')
  const enunciado = 'A figura fictícia está na segunda página do caderno.'
  const usuario = await criarConta(banco, conta)
  try {
    const arquivo = Buffer.from(gerarPdf(['texto', 'imagem'], 1))
    expect((await arquivos.upload(caminho, arquivo, { contentType: 'application/pdf' })).error).toBeNull()
    await banco.from('materiais').insert({ id: material, prova_id: prova!.id, criado_por: revisor!.id,
      tipo: 'prova_anterior', titulo: 'Caderno fictício com figura', status: 'pronto', storage_path: caminho }).throwOnError()
    await banco.from('questoes').insert({ id: questao, prova_id: prova!.id, assunto_id: assunto!.id,
      origem: 'oficial', status: 'aprovada', material_id: material, numero_original: 1, enunciado, gabarito: 'A',
      alternativas: ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: `Opção ${letra}` })), hash_conteudo: '' }).throwOnError()
    await banco.from('questao_citacoes').insert({ questao_id: questao, material_id: material, pagina: 2,
      citacao: enunciado, papel: 'gerador', verificada: true }).throwOnError()
    await page.setViewportSize({ width: 360, height: 800 })
    const erros = acompanharErros(page)
    await entrar(page, conta)
    await expect(page).toHaveURL(/\/questoes$/)
    await page.goto(`/questoes/${questao}?modo=prova_real`)
    const imagem = page.getByRole('img', { name: /Ampliar a página 2/ })
    const marcador = page.getByTestId('marcador-questao')
    await expect(imagem).toBeVisible()
    await expect(marcador).toBeVisible()
    await expect(imagem).not.toHaveJSProperty('naturalWidth', 0)
    const lerAzul = () => imagem.evaluate((elemento: HTMLImageElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const pincel = canvas.getContext('2d')!
      pincel.drawImage(elemento, 0, 0, 1, 1)
      return pincel.getImageData(0, 0, 1, 1).data[2]!
    })
    const azul = await lerAzul()
    expect(azul).toBeGreaterThan(120)
    expect(azul).toBeLessThan(150)
    await expect(page.getByRole('radio')).toHaveCount(5)
    await expect(page.getByRole('heading', { name: 'Referências' })).toHaveCount(0)
    await verificarTela(page)
    expect(erros).toEqual([])

    await page.goto('/questoes?modo=prova_real')
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    await page.getByRole('button', { name: 'Baixar questões para estudar offline' }).click()
    await expect(page.getByText('Questões no pacote: 1')).toBeVisible()
    await expect(imagem).not.toHaveJSProperty('naturalWidth', 0)
    await context.setOffline(true)
    await page.goto('/')
    await expect(page).toHaveURL(/\/estudo-offline$/)
    await expect(page.getByText(/Sem conexão/)).toBeVisible()
    await expect(marcador).toBeVisible()
    await expect(imagem).not.toHaveJSProperty('naturalWidth', 0)
    expect(await lerAzul()).toBe(azul)
    await verificarTela(page)
    await page.getByRole('radio', { name: 'A. Opção A' }).check()
    await page.getByRole('button', { name: 'Responder', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Resposta correta' })).toBeVisible()
    await expect(page.getByText('Pendências para enviar: 1')).toBeVisible()
    await expect(page.getByText('Gabarito: A')).toBeVisible()
    expect((await banco.from('respostas').select('id', { count: 'exact', head: true }).eq('usuario_id', usuario).throwOnError()).count).toBe(0)
    await context.setOffline(false)
    await expect(page.getByText(/Pendências para enviar/)).toHaveCount(0)
    const { data: respostas } = await banco.from('respostas').select('questao_id,modo').eq('usuario_id', usuario).throwOnError()
    expect(respostas).toEqual([{ questao_id: questao, modo: 'prova_real' }])
  }
  finally {
    await banco.auth.admin.deleteUser(usuario)
    await banco.from('questoes').delete().eq('id', questao)
    await banco.from('materiais').delete().eq('id', material)
    await arquivos.remove([caminho])
  }
})

test('gráficos exibem os valores das RPCs e conquistas mostram o estado do catálogo', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'Os gráficos usam respostas semeadas na prova fictícia.')
  test.setTimeout(120_000)
  const banco = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const sufixo = randomUUID().slice(0, 8)
  const conta = { email: `graficos-${sufixo}@exemplo.test`, papel: 'estudante' } as const
  const usuario = await criarConta(banco, conta)
  const { data: prova } = await banco.from('provas').select('id').eq('nome', 'Prova de exemplo').single()
  const { data: folhas } = await banco.from('assuntos').select('id,codigo').eq('prova_id', prova!.id).in('codigo', ['3.1', '3.2']).order('codigo')
  const questoes = [randomUUID(), randomUUID(), randomUUID()]
  const alternativas = ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: `Opção ${letra}` }))
  const hoje = new Date().toISOString()
  const anterior = new Date(Date.now() - 8 * 86_400_000).toISOString()
  const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 })
  const rpc = (nome: string) => page.waitForResponse(resposta => resposta.ok() && new URL(resposta.url()).pathname.endsWith(`/rpc/${nome}`))

  try {
    expect((await banco.from('questoes').insert(questoes.map((id, indice) => ({ id, prova_id: prova!.id,
      assunto_id: folhas![indice % 2]!.id, enunciado: `Questão fictícia de gráfico ${id}`, alternativas,
      origem: 'gerada', gabarito: 'A', justificativa: 'Justificativa fictícia de teste.', status: 'aprovada', hash_conteudo: '' })))).error).toBeNull()
    expect((await banco.from('respostas').insert(Array.from({ length: 7 }, (_, indice) => ({
      usuario_id: usuario, questao_id: questoes[indice < 5 ? 0 : 1], alternativa: indice < 5 ? 'B' : 'A',
      correta: indice >= 5, modo: 'nova', respondida_em: indice < 5 ? anterior : hoje, id_cliente: randomUUID(),
    })))).error).toBeNull()
    expect((await banco.from('conquistas_usuario').insert({ usuario_id: usuario, codigo: 'primeira_resposta', obtida_em: hoje })).error).toBeNull()

    const erros = acompanharErros(page)
    await entrar(page, conta)
    const [resumoRpc, assuntosRpc, fracosRpc, semanaRpc] = await Promise.all([
      rpc('resumo_estudo'), rpc('desempenho_por_assunto'), rpc('assuntos_mais_fracos'), rpc('evolucao_desempenho'),
      page.getByRole('link', { name: 'Gráficos' }).click(),
    ])
    const resumo = await resumoRpc.json()
    expect(resumo).toMatchObject({ respondidas: 7, acertos: 2, estoque_disponivel: 1 })
    const definicoes = page.locator('main dl').first().locator('dd')
    await expect(definicoes).toHaveText(['7', '2', percentual.format(resumo.taxa), '1'])
    const raiz = (await assuntosRpc.json()).find((item: { codigo: string }) => item.codigo === '3')
    const porAssunto = page.getByRole('table', { name: 'Acertos e taxas por assunto' })
    await expect(porAssunto.getByRole('row', { name: /^3 ·/ })).toContainText(`${raiz.acertos}/${raiz.total}`)
    await expect(porAssunto.getByRole('row', { name: /^3 ·/ })).toContainText(percentual.format(raiz.taxa_suavizada))
    const [filhosRpc] = await Promise.all([rpc('desempenho_por_assunto'), porAssunto.getByRole('button', { name: /^3 ·/ }).click()])
    expect(filhosRpc.request().postDataJSON()).toMatchObject({ p_nivel: 2 })
    const filho = (await filhosRpc.json()).find((item: { codigo: string }) => item.codigo === '3.1')
    await expect(porAssunto.getByRole('row', { name: /^3\.1 ·/ })).toContainText(`${filho.acertos}/${filho.total}`)

    const [fraco] = await fracosRpc.json()
    expect(fraco.codigo).toBe('3.1')
    await expect(page.getByRole('heading', { name: 'Assuntos mais fracos' }).locator('..').getByRole('listitem')).toContainText(`${fraco.acertos} de ${fraco.total} acertos`)
    const valores = page.getByRole('table', { name: 'Acertos por período' })
    await page.getByText('Ver valores por período').click()
    await expect(valores.locator('tbody tr')).toHaveCount((await semanaRpc.json()).length)
    const [diaRpc] = await Promise.all([rpc('evolucao_desempenho'), page.getByLabel('Período').selectOption('dia')])
    expect(diaRpc.request().postDataJSON()).toMatchObject({ p_granularidade: 'dia' })
    const [filtroRpc] = await Promise.all([rpc('evolucao_desempenho'), page.getByLabel('Assunto da evolução').selectOption(folhas![1]!.id)])
    const [periodo] = await filtroRpc.json()
    expect(periodo).toMatchObject({ total: 2, acertos: 2, taxa: 1 })
    if (!await valores.isVisible()) await page.getByText('Ver valores por período').click()
    await expect(valores.locator('tbody tr')).toHaveText([new RegExp(`2/2.*${percentual.format(periodo.taxa)}`)])
    const [todosOsPeriodos] = await Promise.all([rpc('evolucao_desempenho'), page.getByLabel('Assunto da evolução').selectOption('')])
    if (!await valores.isVisible()) await page.getByText('Ver valores por período').click()
    await expect(valores.locator('tbody tr')).toHaveCount((await todosOsPeriodos.json()).length)
    await expect(page.locator('canvas')).toHaveCount(2)
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('graficos-desktop.png'), fullPage: true })
    await page.setViewportSize({ width: 360, height: 800 })
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('graficos-celular.png'), fullPage: true })

    await page.goto('/conquistas')
    await expect(page.getByRole('listitem').filter({ has: page.locator('img') })).toHaveCount(10)
    const obtida = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Novata' }) })
    await expect(obtida).toContainText('Obtida em')
    await expect(obtida.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/)
    await expect(obtida.locator('img')).toHaveJSProperty('naturalWidth', 80)
    await expect(obtida.locator('img')).toHaveCSS('filter', 'none')
    const bloqueada = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Dedicada' }) })
    await expect(bloqueada).toContainText('Bloqueada')
    await expect(bloqueada).toContainText('Cumpriu a meta diária em 10 dias.')
    await expect(bloqueada.locator('img')).toHaveCSS('filter', 'grayscale(1)')
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('conquistas-celular.png'), fullPage: true })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.screenshot({ path: dados.outputPath('conquistas-desktop.png'), fullPage: true })
    expect(erros).toEqual([])
  }
  finally {
    await banco.auth.admin.deleteUser(usuario)
    await banco.from('questoes').delete().in('id', questoes)
  }
})

test('estudo registra uma tentativa, mostra fonte e meta, respeita o teto e mantém o treino', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'O estudo usa a prova fictícia.')
  test.setTimeout(120_000)
  const banco = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const marca = randomUUID()
  const conta = { email: `estudo-${marca.slice(0, 8)}@exemplo.test`, papel: 'estudante' } as const
  const usuario = await criarConta(banco, conta)
  const { data: prova } = await banco.from('provas').select('id').eq('nome', 'Prova de exemplo').single()
  const { data: assunto } = await banco.from('assuntos').select('id').eq('prova_id', prova!.id).eq('codigo', '1').single()
  const { data: adminBanco } = await banco.from('perfis').select('id').eq('papel', 'admin').limit(1).single()
  const material = randomUUID()
  const segunda = randomUUID()
  const primeira = randomUUID()
  const fonte = 'Esta é uma fonte fictícia para conferir a referência completa no estudo.'
  const alternativas = ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: `Opção ${letra}` }))
  try {
    expect((await banco.from('materiais').insert({ id: material, prova_id: prova!.id, criado_por: adminBanco!.id,
      tipo: 'livro', titulo: 'Fonte fictícia de estudo', status: 'pronto' })).error).toBeNull()
    expect((await banco.from('paginas_material').insert({ material_id: material, pagina: 1, texto: fonte, origem: 'pdf_texto' })).error).toBeNull()
    expect((await banco.from('questoes').insert([primeira, segunda].map(id => ({ id, prova_id: prova!.id, assunto_id: assunto!.id,
      enunciado: `Questão fictícia ${id}`, origem: 'gerada', alternativas, gabarito: 'A', justificativa: fonte, status: 'aprovada', hash_conteudo: '' })))).error).toBeNull()
    expect((await banco.from('questao_citacoes').insert({ questao_id: primeira, material_id: material, pagina: 1,
      citacao: fonte, papel: 'gerador', verificada: true })).error).toBeNull()
    await page.setViewportSize({ width: 360, height: 800 })
    let esperaTeto = false
    const erros = acompanharErros(page, mensagem => esperaTeto
      && mensagem.location().url.endsWith('/rest/v1/rpc/registrar_resposta')
      && /status of 400 \(Bad Request\)/.test(mensagem.text()))
    await entrar(page, conta)
    await page.getByRole('button', { name: 'Alterar meta' }).click()
    await page.getByLabel('Meta diária').fill('1')
    await page.getByRole('button', { name: 'Salvar meta' }).click()
    await expect(page.getByText('Meta atualizada.')).toBeVisible()
    await page.getByLabel('Assunto').selectOption(assunto!.id)
    await expect(page.getByRole('link', { name: 'Abrir questão' })).toBeVisible()
    await page.goto(`/questoes/${primeira}?modo=novas&assunto=${assunto!.id}`)
    await page.getByRole('radio', { name: 'B. Opção B' }).check()
    await page.getByRole('button', { name: 'Confirmar resposta' }).click({ clickCount: 2 })
    await expect(page.getByText('Resposta errada. Gabarito: A')).toBeVisible()
    await expect(page.getByText('Resposta errada. Gabarito: A').locator('..')).toHaveClass(/resposta-errada/)
    await expect(page.getByText('Meta do dia cumprida!').locator('svg')).toHaveCSS('animation-name', 'none')
    const conquista = page.locator('p').filter({ hasText: 'Nova conquista: Novata' })
    await expect(conquista.locator('img')).toHaveJSProperty('naturalWidth', 80)
    await expect(page.getByText('+20 XP', { exact: true })).toBeVisible()
    await expect(page.getByText('Sequência: 1 dia')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Abrir material' })).toHaveAttribute('href', `/materiais/${material}?pagina=1`)
    expect((await banco.from('respostas').select('id', { count: 'exact', head: true }).eq('usuario_id', usuario)).count).toBe(1)
    await verificarTela(page)
    expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
    await page.screenshot({ path: dados.outputPath('estudo-360.png') })
    await page.getByRole('button', { name: 'Próxima questão' }).click()
    await expect(page).toHaveURL(`/questoes/${segunda}?modo=novas&assunto=${assunto!.id}`)
    await expect(page.getByRole('button', { name: 'Confirmar resposta' })).toBeVisible()
    await page.goto(`/materiais/${material}?pagina=1`)
    await expect(page.getByRole('heading', { name: 'Página 1' })).toBeVisible()
    await expect(page.getByText(fonte, { exact: true })).toBeVisible()
    expect((await banco.from('respostas').insert(Array.from({ length: 19 }, () => ({ usuario_id: usuario, questao_id: primeira,
      alternativa: 'B', correta: false, modo: 'nova', respondida_em: new Date().toISOString(), id_cliente: randomUUID() })))).error).toBeNull()
    await page.goto(`/questoes/${segunda}`)
    await page.getByRole('radio', { name: 'A. Opção A' }).check()
    esperaTeto = true
    const [rejeicao] = await Promise.all([
      page.waitForResponse(resposta => resposta.url().endsWith('/rest/v1/rpc/registrar_resposta') && resposta.status() === 400),
      page.getByRole('button', { name: 'Confirmar resposta' }).click(),
    ])
    expect(await rejeicao.json()).toMatchObject({ code: 'DL001' })
    await expect(page.getByText(/Você fez as 20 questões novas de hoje/)).toBeVisible()
    esperaTeto = false
    await page.getByRole('link', { name: 'Abrir Treino' }).click()
    await page.getByRole('link', { name: 'Abrir questão' }).click()
    await page.getByRole('button', { name: 'Contestar questão' }).click()
    await page.getByRole('button', { name: 'Confirmar contestação' }).click()
    await expect(page.getByText('Questão contestada e retirada do estoque.')).toBeVisible()
    await page.getByRole('link', { name: 'Voltar para a fila' }).click()
    await expect(page.getByText('Nada para revisar.')).toBeVisible()
    expect(erros).toEqual([])
  }
  finally {
    await banco.auth.admin.deleteUser(usuario)
    await banco.from('questoes').delete().in('id', [primeira, segunda])
    await banco.from('materiais').delete().eq('id', material)
  }
})

test('estudo offline retoma após recarregar e sincroniza sem duplicar XP', async ({ page, context }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'O pacote usa a prova fictícia.')
  test.setTimeout(120_000)
  const banco = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const marca = randomUUID()
  const conta = { email: `offline-${marca.slice(0, 8)}@exemplo.test`, papel: 'estudante' } as const
  const usuario = await criarConta(banco, conta)
  const { data: prova } = await banco.from('provas').select('id,limite_novas_dia').eq('nome', 'Prova de exemplo').single().throwOnError()
  const { data: assunto } = await banco.from('assuntos').select('id').eq('prova_id', prova!.id).eq('codigo', '1').single().throwOnError()
  const questoes = Array.from({ length: 5 }, () => randomUUID())
  const alternativas = ['A', 'B', 'C', 'D', 'E'].map(letra => ({ letra, texto: `Opção ${letra}` }))

  try {
    await banco.from('provas').update({ limite_novas_dia: 5 }).eq('id', prova!.id).throwOnError()
    await banco.from('questoes').insert(questoes.map(id => ({
      id, prova_id: prova!.id, assunto_id: assunto!.id, enunciado: `Questão fictícia offline ${id}`,
      origem: 'gerada', alternativas, gabarito: 'A', justificativa: 'Justificativa fictícia para testar a correção offline.',
      status: 'aprovada', hash_conteudo: '',
    }))).throwOnError()

    await entrar(page, conta)
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
    await page.getByRole('button', { name: 'Baixar questões para estudar offline' }).click()
    await expect(page.getByText('Questões no pacote: 5')).toBeVisible()
    await page.setViewportSize({ width: 360, height: 800 })
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText('Último estado salvo · Atualiza ao voltar a conexão.')).toBeVisible()
    await verificarTela(page)

    const inicioOffline = Date.now()
    for (let indice = 0; indice < 3; indice++) {
      await page.getByRole('radio', { name: 'A. Opção A' }).check()
      await page.getByRole('button', { name: 'Responder', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Resposta correta' })).toBeVisible()
      await expect(page.getByText('Justificativa fictícia para testar a correção offline.')).toBeVisible()
      await page.getByRole('button', { name: 'Próxima questão' }).click()
      if (indice === 0) await page.reload()
    }
    await page.getByRole('button', { name: 'Contestar questão' }).click()
    await page.getByLabel('Motivo da contestação (opcional)').fill('Contestação fictícia offline.')
    await page.getByRole('button', { name: 'Confirmar contestação' }).click()
    await page.getByRole('radio', { name: 'A. Opção A' }).check()
    await page.getByRole('button', { name: 'Responder', exact: true }).click()
    await page.getByRole('button', { name: 'Concluir pacote' }).click()
    await expect(page.getByText('Pendências para enviar: 5')).toBeVisible()
    const fimOffline = Date.now()
    expect((await banco.from('respostas').select('id', { count: 'exact', head: true }).eq('usuario_id', usuario).throwOnError()).count).toBe(0)

    await banco.from('provas').update({ limite_novas_dia: 3 }).eq('id', prova!.id).throwOnError()
    await page.route('**/rest/v1/rpc/registrar_resposta', async (rota) => {
      const resposta = await rota.fetch()
      expect(resposta.ok()).toBe(true)
      await rota.abort()
    }, { times: 1 })
    await context.setOffline(false)
    await expect(page.getByText('A fila continua neste dispositivo. Tente sincronizar novamente.')).toBeVisible()
    expect((await banco.from('respostas').select('id', { count: 'exact', head: true }).eq('usuario_id', usuario).throwOnError()).count).toBe(1)
    await page.getByRole('button', { name: 'Sincronizar agora' }).click()
    await expect(page.getByText(/Respostas descartadas porque o teto de questões novas foi atingido: 1/)).toBeVisible()
    await expect(page.getByText(/Pendências para enviar/)).toHaveCount(0)
    await expect(page.getByText(/3 de 20 respostas · 30 XP/)).toBeVisible()

    const { data: respostas } = await banco.from('respostas').select('id_cliente,questao_id,respondida_em,xp_ganho').eq('usuario_id', usuario).throwOnError()
    expect(respostas).toHaveLength(3)
    expect(new Set(respostas!.map(resposta => resposta.id_cliente)).size).toBe(3)
    expect(new Set(respostas!.map(resposta => resposta.questao_id)).size).toBe(3)
    for (const resposta of respostas!) {
      expect(resposta.xp_ganho).toBe(10)
      expect(Date.parse(resposta.respondida_em)).toBeGreaterThanOrEqual(inicioOffline)
      expect(Date.parse(resposta.respondida_em)).toBeLessThanOrEqual(fimOffline)
    }
    const { data: contestacao } = await banco.from('contestacoes').select('motivo').eq('usuario_id', usuario).single().throwOnError()
    expect(contestacao?.motivo).toBe('Contestação fictícia offline.')
    await verificarTela(page)
    await page.screenshot({ path: dados.outputPath('estudo-offline-360.png') })
    await page.getByRole('link', { name: 'Voltar para questões' }).click()
    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(page).toHaveURL(/\/login$/)
    await context.setOffline(true)
    await page.goto('/estudo-offline')
    await expect(page.getByText('Entre na sua conta com conexão para estudar offline.')).toBeVisible()
    await expect(page.getByText('Meta de hoje')).toHaveCount(0)
  }
  finally {
    await banco.from('provas').update({ limite_novas_dia: prova!.limite_novas_dia }).eq('id', prova!.id).throwOnError()
    await banco.auth.admin.deleteUser(usuario)
    await banco.from('questoes').delete().in('id', questoes).throwOnError()
  }
})

test('uma estudante envia, edita e exclui um PDF privado sem duplicar o arquivo', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'O cadastro de materiais usa a prova fictícia.')
  test.setTimeout(120_000)
  const api = process.env.ESTUDOS_E2E_API!
  const supabase = createClient(api, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const sufixo = randomUUID().slice(0, 8)
  const conta = { email: 'materiais-' + sufixo + '@exemplo.test', papel: 'estudante' } as const
  await criarConta(supabase, conta)
  const erros = acompanharErros(page)
  const titulo = 'Caderno fictício ' + sufixo
  const atualizado = titulo + ' atualizado'
  const arquivo = { name: 'caderno-ficticio.pdf', mimeType: 'application/pdf', buffer: pdfDeTeste() }

  await page.setViewportSize({ width: 360, height: 800 })
  await entrar(page, conta)
  await page.getByRole('link', { name: 'Materiais' }).click()
  await expect(page.getByText('Nenhum material ainda.')).toBeVisible()
  await page.getByRole('button', { name: 'Adicionar o primeiro PDF' }).click()
  await page.getByLabel('Arquivo PDF').setInputFiles(arquivo)
  await page.getByLabel('Título', { exact: true }).fill(titulo)
  await page.getByLabel('Tipo', { exact: true }).selectOption('prova_anterior')
  await page.getByLabel('Banca (opcional)', { exact: true }).fill('Banca de Exemplo')
  await page.getByLabel('Usar como referência de estilo').uncheck()
  await page.getByRole('group', { name: 'Assuntos (opcional)' }).getByRole('checkbox').first().check()
  await verificarTela(page)
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Material enviado.' })).toBeVisible()
  await expect(page.getByText('Prova anterior · Enviado')).toBeVisible()
  const registro = await supabase.from('materiais').select('id,storage_path,total_paginas,sha256,banca,estilo_referencia,materiais_assuntos(assunto_id)')
    .eq('titulo', titulo).single()
  expect(registro.error).toBeNull()
  expect(registro.data).toMatchObject({ total_paginas: 1, banca: 'Banca de Exemplo', estilo_referencia: false })
  expect(registro.data?.sha256).toMatch(/^[a-f0-9]{64}$/)
  expect(registro.data?.materiais_assuntos).toHaveLength(1)

  await page.getByRole('link', { name: titulo, exact: true }).click()
  const pdf = page.getByRole('link', { name: 'Abrir PDF original' })
  await expect(pdf).toBeVisible()
  const resposta = await page.request.get((await pdf.getAttribute('href'))!)
  await expect(resposta).toBeOK()
  expect(await resposta.body()).toEqual(arquivo.buffer)
  const publico = supabase.storage.from('materiais').getPublicUrl(registro.data!.storage_path)
  await expect(await page.request.get(publico.data.publicUrl)).not.toBeOK()

  const falha = await supabase.from('materiais').update({ status: 'erro', erro: 'Falha fictícia de processamento.' })
    .eq('id', registro.data!.id)
  expect(falha.error).toBeNull()
  await page.reload()
  await expect(page.getByText('Falha fictícia de processamento.')).toBeVisible()
  await page.getByRole('button', { name: 'Reprocessar' }).click()
  await expect(page.getByText('Material marcado para reprocessamento.')).toBeVisible()
  await page.getByRole('button', { name: 'Extrair páginas' }).click()
  await expect(page.getByText('Aguardando fatiamento', { exact: true })).toBeVisible()
  await expect(page.getByText('1 de 1 páginas salvas')).toBeVisible()
  await page.getByRole('link', { name: 'Voltar para materiais' }).click()

  await page.getByRole('button', { name: 'Adicionar material' }).click()
  await page.getByLabel('Arquivo PDF').setInputFiles({ ...arquivo, name: 'mesmo-conteudo.pdf' })
  await page.getByLabel('Título', { exact: true }).fill('Outra descrição do mesmo PDF')
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('alert')).toHaveText('Este PDF já foi cadastrado nesta prova.')
  await page.getByRole('button', { name: 'Cancelar' }).click()

  await page.getByRole('button', { name: 'Editar ' + titulo, exact: true }).click()
  await page.getByLabel('Título', { exact: true }).fill(atualizado)
  await page.getByLabel('Banca (opcional)', { exact: true }).fill('Outra Banca de Exemplo')
  await page.getByLabel('Usar como referência de estilo').check()
  await page.getByRole('group', { name: 'Assuntos (opcional)' }).getByRole('checkbox').first().uncheck()
  await page.getByRole('button', { name: 'Salvar alterações' }).click()
  await expect(page.getByRole('link', { name: atualizado, exact: true })).toBeVisible()
  const alteracao = await supabase.from('materiais').select('banca,estilo_referencia,materiais_assuntos(assunto_id)').eq('id', registro.data!.id).single()
  expect(alteracao.data).toMatchObject({ banca: 'Outra Banca de Exemplo', estilo_referencia: true, materiais_assuntos: [] })

  await page.getByLabel('Filtrar por ingestão').selectOption('pronto')
  await expect(page.getByText('Nenhum material corresponde aos filtros.')).toBeVisible()
  await page.getByLabel('Filtrar por ingestão').selectOption('')
  await page.getByRole('button', { name: 'Excluir ' + atualizado, exact: true }).click()
  await page.getByRole('button', { name: 'Confirmar exclusão' }).click()
  await expect(page.getByText('Nenhum material ainda.')).toBeVisible()
  const excluido = await supabase.from('materiais').select('id').eq('id', registro.data!.id).maybeSingle()
  expect(excluido.data).toBeNull()
  const objeto = await supabase.storage.from('materiais').exists(registro.data!.storage_path)
  expect(objeto.data).toBe(false)
  expect(erros).toEqual([])
})

test('um envio interrompido pode ser retomado pelo mesmo cadastro', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'O envio usa a prova fictícia.')
  test.setTimeout(100_000)
  const api = process.env.ESTUDOS_E2E_API!
  const supabase = createClient(api, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const sufixo = randomUUID().slice(0, 8)
  const conta = { email: 'retomar-' + sufixo + '@exemplo.test', papel: 'estudante' } as const
  await criarConta(supabase, conta)
  const titulo = 'Material para retomar ' + sufixo
  const arquivo = { name: 'envio-ficticio.pdf', mimeType: 'application/pdf', buffer: pdfDeTeste() }
  const envio = '**/storage/v1/object/materiais/**'

  await entrar(page, conta)
  await page.getByRole('link', { name: 'Materiais' }).click()
  await page.getByRole('button', { name: 'Adicionar o primeiro PDF' }).click()
  await page.getByLabel('Arquivo PDF').setInputFiles(arquivo)
  await page.getByLabel('Título', { exact: true }).fill(titulo)
  await page.route(envio, async (rota) => {
    if (rota.request().method() !== 'POST') return rota.continue()
    await rota.fulfill({
      status: 503,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { statusCode: '503', error: 'ServiceUnavailable', message: 'Falha de teste' },
    })
  })
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('alert')).toHaveText('O PDF não foi enviado. Selecione o mesmo arquivo para tentar novamente.')
  await page.unroute(envio)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByText('Livro · Envio pendente')).toBeVisible()
  const pendente = await supabase.from('materiais').select('id,storage_path').eq('titulo', titulo).single()
  expect(pendente.error).toBeNull()
  expect(pendente.data?.storage_path).toBeNull()

  await page.getByRole('button', { name: 'Retomar envio' }).click()
  await page.getByLabel('Arquivo PDF').setInputFiles({ ...arquivo, buffer: Buffer.concat([arquivo.buffer, Buffer.from('\n')]) })
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByRole('alert')).toHaveText('Selecione o mesmo PDF usado neste cadastro.')
  await page.getByLabel('Arquivo PDF').setInputFiles(arquivo)
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await expect(page.getByText('Livro · Enviado')).toBeVisible()
  const concluido = await supabase.from('materiais').select('id,storage_path').eq('titulo', titulo).single()
  expect(concluido.error).toBeNull()
  expect(concluido.data?.id).toBe(pendente.data?.id)
  expect(concluido.data?.storage_path).toBeTruthy()
  await page.getByRole('button', { name: 'Excluir ' + titulo, exact: true }).click()
  await page.getByRole('button', { name: 'Confirmar exclusão' }).click()
  await expect(page.getByText('Nenhum material ainda.')).toBeVisible()
})

test('retoma a extração depois de recarregar e envia somente o JPEG da página escaneada', async ({ page }, dados) => {
  test.skip(dados.project.name !== 'com-dados', 'A extração usa a prova fictícia.')
  test.setTimeout(120_000)
  const supabase = createClient(process.env.ESTUDOS_E2E_API!, process.env.ESTUDOS_E2E_CHAVE_ADMIN!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const sufixo = randomUUID().slice(0, 8)
  const conta = { email: 'extracao-' + sufixo + '@exemplo.test', papel: 'estudante' } as const
  await criarConta(supabase, conta)
  const titulo = 'PDF misto fictício ' + sufixo
  const arquivo = {
    name: 'extracao-ficticia.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(gerarPdf([...Array.from({ length: 20 }, () => 'texto' as const), 'imagem'])),
  }

  await page.setViewportSize({ width: 360, height: 800 })
  await entrar(page, conta)
  await page.getByRole('link', { name: 'Materiais' }).click()
  await page.getByRole('button', { name: 'Adicionar o primeiro PDF' }).click()
  await page.getByLabel('Arquivo PDF').setInputFiles(arquivo)
  await page.getByLabel('Título', { exact: true }).fill(titulo)
  await page.getByRole('button', { name: 'Enviar PDF' }).click()
  await page.getByRole('link', { name: titulo, exact: true }).click()
  const registro = await supabase.from('materiais').select('id').eq('titulo', titulo).single()
  expect(registro.error).toBeNull()
  const materialId = registro.data!.id
  const rpcSalvar = '**/rest/v1/rpc/salvar_paginas'
  const lotes: number[][] = []
  let interromper = true
  await page.route(rpcSalvar, async (rota) => {
    const { p_paginas } = rota.request().postDataJSON() as { p_paginas: { pagina: number }[] }
    lotes.push(p_paginas.map(({ pagina }) => pagina))
    if (interromper && p_paginas[0]?.pagina === 21) {
      return rota.fulfill({
        status: 400,
        headers: { 'Access-Control-Allow-Origin': '*' },
        json: { code: '22023', message: 'Falha fictícia' },
      })
    }
    return rota.continue()
  })
  await page.getByRole('button', { name: 'Extrair páginas' }).click()
  await expect(page.getByRole('alert')).toHaveText('Não foi possível salvar o bloco de páginas. Tente retomar a extração.')
  await expect(page.getByText('20 de 21 páginas salvas')).toBeVisible()
  await verificarTela(page)
  await page.screenshot({ path: dados.outputPath('extracao-interrompida.png') })
  const paginas = () => supabase.from('paginas_material').select('pagina,texto,precisa_ocr').eq('material_id', materialId).order('pagina')
  expect((await paginas()).data).toHaveLength(20)

  interromper = false
  const erros = acompanharErros(page)
  await page.reload()
  await page.getByRole('button', { name: 'Retomar extração' }).click()
  await expect(page.getByText('Aguardando OCR', { exact: true })).toBeVisible()
  await expect(page.getByText('21 de 21 páginas salvas')).toBeVisible()
  expect(lotes).toEqual([Array.from({ length: 20 }, (_, i) => i + 1), [21], [21]])
  const extraidas = await paginas()
  expect(extraidas.error).toBeNull()
  expect(extraidas.data).toHaveLength(21)
  expect(extraidas.data?.filter(pagina => pagina.precisa_ocr)).toEqual([{ pagina: 21, texto: '', precisa_ocr: true }])
  expect(extraidas.data?.[0]?.texto).toBe('Primeira linha de um PDF ficticio.\nSegunda linha.')

  const ocr = supabase.storage.from('ocr-temp')
  const imagens = await ocr.list(materialId)
  expect(imagens.data?.map(imagem => imagem.name)).toEqual(['21.jpg'])
  const { data: publico } = ocr.getPublicUrl(`${materialId}/21.jpg`)
  await expect(await page.request.get(publico.publicUrl)).not.toBeOK()
  const { data: imagem, error } = await ocr.download(`${materialId}/21.jpg`)
  expect(error).toBeNull()
  expect(imagem?.type).toBe('image/jpeg')
  const tamanho = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
    const dimensoes = [bitmap.width, bitmap.height]
    bitmap.close()
    return dimensoes
  }, Array.from(new Uint8Array(await imagem!.arrayBuffer())))
  expect(tamanho).toEqual([2000, 1334])
  await page.setViewportSize({ width: 1280, height: 800 })
  await verificarTela(page)
  await page.screenshot({ path: dados.outputPath('extracao-concluida.png') })
  await page.getByRole('link', { name: 'Voltar para materiais' }).click()
  await page.getByRole('button', { name: 'Excluir ' + titulo, exact: true }).click()
  await page.getByRole('button', { name: 'Confirmar exclusão' }).click()
  await expect(page.getByText('Nenhum material ainda.')).toBeVisible()
  expect((await ocr.list(materialId)).data).toEqual([])
  expect(erros).toEqual([])
})
