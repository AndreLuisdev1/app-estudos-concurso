import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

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

  for (const conta of [estudante, admin, semPerfil]) {
    const { data, error } = await supabase.auth.admin.createUser({ email: conta.email, email_confirm: true })
    if (error) throw new Error('Não foi possível criar a conta fictícia.', { cause: error })
    if (conta.papel) {
      const resultado = await supabase.from('perfis').insert({ id: data.user.id, nome: conta.papel, papel: conta.papel })
      if (resultado.error) throw new Error('Não foi possível criar o perfil fictício.', { cause: resultado.error })
    }
  }
})

function acompanharErros(page: Page) {
  const erros: string[] = []
  page.on('pageerror', (erro) => erros.push(erro.message))
  page.on('console', (mensagem) => {
    if (mensagem.type() === 'error' || /hydration|NUXT_E4011/i.test(mensagem.text())) erros.push(mensagem.text())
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
    ['/conquistas', 'Conquistas', 'Primeiro passo'],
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
  if (provas) {
    await page.getByRole('button', { name: 'Treino' }).click()
    await expect(page.getByText('Nada para revisar.')).toBeVisible()
    await page.getByRole('button', { name: 'Prova real' }).click()
    await expect(page.getByText('Ainda não há provas anteriores.')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Ativar tema escuro' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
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
    await expect(page.getByText('Nenhum lote ainda.')).toBeVisible()
    await verificarTela(page)
    await page.getByRole('link', { name: 'Configurar prova' }).click()
    await expect(page.getByRole('heading', { name: 'Enviar materiais' })).toBeVisible()
  }
  await verificarTela(page)
  expect(erros).toEqual([])
})
