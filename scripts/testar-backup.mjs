import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = fileURLToPath(new URL('..', import.meta.url))
const temporarios = resolve(tmpdir())
const pasta = mkdtempSync(join(temporarios, 'estudos-backup-'))
const projeto = `estudos-backup-${process.pid}`
const banco = 'supabase_db_' + projeto
const configuracao = join(pasta, 'supabase')
const imagem = join(pasta, 'estudos.tar.gz.age')
const identidade = join(pasta, 'identidade.txt')
const bash = process.platform === 'win32' ? join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe') : 'bash'

function rodar(comando, argumentos, opcoes = {}) {
  const retorno = spawnSync(comando, argumentos, {
    cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opcoes,
  })
  if (retorno.error) throw retorno.error
  if (retorno.status !== 0) throw new Error(`Falhou ${comando} (código ${retorno.status}).`)
  return retorno.stdout?.trim()
}

function supabase(...argumentos) {
  return rodar(process.execPath, [
    process.env.npm_execpath, 'exec', '--yes', '--package=supabase@3.4.0', '--',
    'supabase', ...argumentos, '--workdir', pasta,
  ])
}

function psql(sql) {
  return rodar('docker', ['exec', '-i', banco, 'psql', '-XqAt', '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-f', '-'], { input: sql, stdio: ['pipe', 'pipe', 'inherit'] })
}

const conferir = `
  select count(*) from auth.users where email like '%@exemplo.test';
  select count(*) from public.perfis;
  select count(*) from public.provas where nome = 'Prova de exemplo';
  select count(*) from pg_catalog.pg_tables
   where schemaname = 'public' and tablename = 'perfis' and rowsecurity;
`

let configurado = false
try {
  mkdirSync(configuracao)
  cpSync(join(raiz, 'supabase', 'migrations'), join(configuracao, 'migrations'), { recursive: true })
  writeFileSync(join(configuracao, 'config.toml'), readFileSync(join(raiz, 'supabase', 'config.toml'), 'utf8')
    .replace(/^project_id = ".*"$/m, `project_id = "${projeto}"`)
    .replace(/^(port|shadow_port) = 5442(\d)$/gm, '$1 = 1642$2')
    .replace('[db.seed]', '[db.seed]\nenabled = false'))
  configurado = true
  supabase('start', '-x', 'realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor')

  psql(readFileSync(join(raiz, 'supabase', 'tests', 'fixtures_base.psql'), 'utf8'))
  psql(readFileSync(join(raiz, 'supabase', 'seed-dev.sql'), 'utf8'))
  assert.equal(psql(conferir), '3\n2\n1\n1')

  const { DB_URL } = JSON.parse(supabase('status', '-o', 'json'))
  assert.equal(new URL(DB_URL).port, '16422')
  rodar('age-keygen', ['-o', identidade], { stdio: ['ignore', 'pipe', 'pipe'] })
  const destinatario = rodar('age-keygen', ['-y', identidade])
  const envBackup = { ...process.env, SUPABASE_DB_URL: DB_URL, BACKUP_AGE_DESTINATARIO: destinatario }
  rodar(bash, ['scripts/gerar-backup.sh', join(pasta, 'sem-private.age')], { env: envBackup })
  psql(`
    create schema private;
    create table private.exemplo_backup (valor text not null);
    insert into private.exemplo_backup values ('Dado fictício');
  `)
  rodar(bash, ['scripts/gerar-backup.sh', imagem], { env: envBackup })
  const arquivo = join(pasta, 'estudos.tar.gz')
  rodar('age', ['-d', '-i', identidade, '-o', arquivo, imagem])
  rodar('tar', ['-xzf', arquivo, '-C', pasta, 'esquema.sql', 'dados.sql'])

  const esquema = readFileSync(join(pasta, 'esquema.sql'), 'utf8')
  const dados = readFileSync(join(pasta, 'dados.sql'), 'utf8')
  assert.match(esquema, /CREATE TABLE (?:IF NOT EXISTS )?"?public"?\."?perfis"?/)
  assert.match(esquema, /CREATE TABLE (?:IF NOT EXISTS )?"?private"?\."?exemplo_backup"?/)
  assert.match(dados, /^COPY "?auth"?\."?users"?\b/m)
  assert.doesNotMatch(dados, /^COPY "?auth"?\."?(sessions|refresh_tokens|schema_migrations)"?\b/m)
  psql(`
    delete from auth.users where email like '%@exemplo.test';
    delete from public.provas;
    delete from public.configuracoes;
    delete from public.provedores_modelo;
    delete from public.conquistas;
    delete from private.exemplo_backup;
  `)
  assert.equal(psql(conferir), '0\n0\n0\n1')
  psql('SET session_replication_role = replica;\n' + dados)
  assert.equal(psql(conferir), '3\n2\n1\n1')
  assert.equal(psql("select valor from private.exemplo_backup;"), 'Dado fictício')
  console.log('Backup com e sem private. Restauração dos dados de public, private e auth e conferência de RLS concluídas.')
}
finally {
  try {
    if (configurado) supabase('stop', '--no-backup')
  }
  finally {
    if (dirname(pasta) === temporarios) rmSync(pasta, { recursive: true, force: true })
  }
}
