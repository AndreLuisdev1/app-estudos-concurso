import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { criarBancoProvedores } from '../_shared/provedores/banco.ts'
import { criarProvedores } from '../_shared/provedores/http.ts'
import { criarHandler, type BancoReposicao } from './handler.ts'

Deno.serve(criarHandler(Deno.env.get('CRON_SECRET'), (sinal) => {
  const url = Deno.env.get('SUPABASE_URL')
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !chave) throw new Error('supabase_sem_configuracao')
  const cliente = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url, opcoes) => fetch(url, { ...opcoes, signal: sinal }) },
  })

  function conferir<T>(resposta: { data: T; error: unknown }, operacao: string): T {
    if (resposta.error) throw new Error(operacao)
    return resposta.data
  }

  const banco: BancoReposicao = {
    ...criarBancoProvedores(cliente),
    async reivindicar() {
      return conferir(await cliente.rpc('reivindicar_tarefa').maybeSingle(), 'reivindicar_tarefa')
    },
    async contexto(id) {
      return conferir(await cliente.rpc('contexto_reposicao', { p_tarefa: id }), 'contexto_reposicao')
    },
    async paginas(trecho) {
      return conferir(await cliente.from('paginas_material').select('pagina,texto').eq('material_id', trecho.material_id)
        .gte('pagina', trecho.pagina_inicio).lte('pagina', trecho.pagina_fim).order('pagina'), 'paginas_material') ?? []
    },
    async salvarSugestao(id, sugestao) {
      conferir(await cliente.rpc('salvar_etapa', {
        p_tarefa: id, p_proxima_etapa: 'verificacao', p_estado: { versao_prompt: 'v2', sugestao },
      }), 'salvar_etapa')
    },
    async gravarPendencia(id, sugestao) {
      conferir(await cliente.rpc('publicar_questao', {
        p_tarefa: id, p_questao: sugestao.questao, p_citacoes: sugestao.citacoes,
      }), 'publicar_questao')
    },
    async descartar(id, motivo, falha = false) {
      conferir(await cliente.rpc('descartar_tarefa', {
        p_tarefa: id, p_motivo: motivo, p_falha: falha,
      }), 'descartar_tarefa')
    },
  }
  return { banco, provedores: criarProvedores(nome => Deno.env.get(nome)) }
}))
