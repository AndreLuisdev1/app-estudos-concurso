import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('a abertura mostra o estado inicial sem erros no navegador', async ({ page }) => {
  const erros: string[] = []

  page.on('pageerror', (erro) => erros.push(erro.message))
  page.on('console', (mensagem) => {
    if (mensagem.type() === 'error' || /hydration/i.test(mensagem.text())) {
      erros.push(mensagem.text())
    }
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Estudos da Julia' })).toBeVisible()
  await expect(page.getByText('Ainda não há prova configurada. O André está preparando o conteúdo.')).toBeVisible()

  const resultado = await new AxeBuilder({ page }).analyze()
  expect(resultado.violations).toEqual([])
  expect(erros).toEqual([])
})
