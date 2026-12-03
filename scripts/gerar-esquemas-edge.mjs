import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const nomes = ['gerador', 'respondedor', 'auditor', 'estruturacao']
const destino = new URL('../supabase/functions/_shared/esquemas/', import.meta.url)
mkdirSync(destino, { recursive: true })

for (const nome of nomes) {
  const arquivo = nome + '.schema.json'
  const esquema = readFileSync(new URL('../esquemas/' + arquivo, import.meta.url), 'utf8')
  writeFileSync(new URL(arquivo, destino), esquema.replaceAll('\r\n', '\n'))
}

const prompt = readFileSync(new URL('../prompts/gerador.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
writeFileSync(new URL('../../gerar-questoes/prompt.ts', destino), 'export const promptGerador = ' + JSON.stringify(prompt) + '\n')
