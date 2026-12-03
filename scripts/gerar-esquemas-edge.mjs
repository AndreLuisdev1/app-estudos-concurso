import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const nomes = ['gerador', 'respondedor', 'auditor', 'estruturacao']
const destino = new URL('../supabase/functions/_shared/esquemas/', import.meta.url)
mkdirSync(destino, { recursive: true })

for (const nome of nomes) {
  const arquivo = nome + '.schema.json'
  const esquema = readFileSync(new URL('../esquemas/' + arquivo, import.meta.url), 'utf8')
  writeFileSync(new URL(arquivo, destino), esquema.replaceAll('\r\n', '\n'))
}
