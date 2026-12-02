import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const temporarios = resolve(tmpdir())
const pasta = mkdtempSync(join(temporarios, 'estudos-e2e-'))
const npm = process.env.npm_execpath
const projeto = `estudos-e2e-${process.pid}`
const pastaSupabase = join(pasta, 'supabase')

function supabase(args, stdio) {
  return spawnSync(process.execPath, [
    npm, 'exec', '--yes', '--package=supabase@3.4.0', '--', 'supabase', ...args, '--workdir', pasta,
  ], { cwd: raiz, encoding: 'utf8', stdio })
}

let codigo
let configurado = false
try {
  mkdirSync(pastaSupabase)
  for (const item of ['migrations', 'seed-dev.sql']) {
    cpSync(join(raiz, 'supabase', item), join(pastaSupabase, item), { recursive: true })
  }
  const configuracao = readFileSync(join(raiz, 'supabase', 'config.toml'), 'utf8')
    .replace(/^project_id = ".*"$/m, `project_id = "${projeto}"`)
    // Portas abaixo da faixa efêmera padrão do Linux, usada pelo runner do CI.
    .replace(/^(port|shadow_port) = 5442(\d)$/gm, '$1 = 1542$2')
    .replace('[db.seed]', '[db.seed]\nenabled = false')
  writeFileSync(join(pastaSupabase, 'config.toml'), configuracao)
  configurado = true

  const servicosExcluidos = 'realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor'
  const inicio = supabase(['start', '-x', servicosExcluidos], ['ignore', 'pipe', 'inherit'])
  if (inicio.status !== 0) throw new Error('Não foi possível iniciar o Supabase isolado para os testes.')
  const status = supabase(['status', '-o', 'json'], ['ignore', 'pipe', 'inherit'])
  if (status.status !== 0) throw new Error('Não foi possível consultar o Supabase dos testes.')
  const dados = JSON.parse(status.stdout)

  const testes = spawnSync(process.execPath, [
    join(raiz, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...process.argv.slice(2),
  ], {
    cwd: raiz,
    stdio: 'inherit',
    env: {
      ...process.env,
      ESTUDOS_E2E_STACK: projeto,
      ESTUDOS_E2E_API: dados.API_URL,
      ESTUDOS_E2E_CHAVE_PUBLICA: dados.PUBLISHABLE_KEY,
      ESTUDOS_E2E_CHAVE_ADMIN: dados.SERVICE_ROLE_KEY,
      ESTUDOS_E2E_EMAIL: dados.MAILPIT_URL,
    },
  })
  codigo = testes.status ?? 1
}
finally {
  if (configurado) {
    const parado = supabase(['stop', '--no-backup'], ['ignore', 'pipe', 'inherit'])
    if (parado.status !== 0) codigo = 1
  }
  if (dirname(pasta) === temporarios) rmSync(pasta, { recursive: true, force: true })
}

process.exitCode = codigo ?? 1
