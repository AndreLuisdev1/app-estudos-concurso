import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const pastaTestes = join(raiz, 'testes-locais')
const banco = 'supabase_db_app-estudos-concurso'
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'])

if (docker.status !== 0) {
  const gitBash = join(process.env.ProgramFiles ?? '', 'Git', 'bin', 'bash.exe')
  const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash'
  const resultado = spawnSync(bash, ['testes-locais/testar.sh'], { cwd: raiz, stdio: 'inherit' })
  if (resultado.error) console.error(resultado.error.message)
  process.exit(resultado.status ?? 1)
}

const senha = spawnSync('docker', ['exec', banco, 'printenv', 'POSTGRES_PASSWORD'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit'],
})
if (senha.status !== 0 || !senha.stdout.trim()) {
  console.error('Inicie o banco deste projeto com npm run db:start.')
  process.exit(1)
}

const resultado = spawnSync('docker', [
  'run', '--rm', '--network', `container:${banco}`,
  '--mount', `type=bind,source=${join(raiz, 'supabase', 'tests')},target=/projeto/supabase/tests,readonly`,
  '--mount', `type=bind,source=${pastaTestes},target=/projeto/testes-locais,readonly`,
  '--env', 'PGPASSWORD', '--env', 'PGHOST=127.0.0.1', '--env', 'PGUSER=postgres', '--env', 'PGDATABASE=postgres',
  '--entrypoint', 'sh', 'public.ecr.aws/supabase/pg_prove:3.36',
  '/projeto/testes-locais/testar.sh', '--supabase-local',
], {
  env: { ...process.env, PGPASSWORD: senha.stdout.trim() },
  stdio: 'inherit',
})
if (resultado.error) console.error(resultado.error.message)
process.exit(resultado.status ?? 1)
