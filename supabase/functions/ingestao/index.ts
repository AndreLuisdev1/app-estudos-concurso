import { criarProvedores } from '../_shared/provedores/http.ts'
import { criarBanco } from './banco.ts'
import { criarHandler } from './handler.ts'

Deno.serve(criarHandler(Deno.env.get('CRON_SECRET'), (sinal) => {
  const url = Deno.env.get('SUPABASE_URL')
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !chave) throw new Error('supabase_sem_configuracao')
  return {
    banco: criarBanco(url, chave, sinal),
    provedores: criarProvedores(nome => Deno.env.get(nome)),
  }
}))
