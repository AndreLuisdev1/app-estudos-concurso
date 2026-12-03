import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'
import type { BancoProvedores } from './cotas.ts'
import type { Modelo } from './provedores.ts'

function conferir<T>({ data, error }: { data: T; error: unknown }, operacao: string): T {
  if (error) throw new Error(operacao)
  return data
}

export function criarBancoProvedores(banco: SupabaseClient): BancoProvedores {
  return {
    async escolherModelo(etapa, tokens, familias = [], ignorados = []) {
      return conferir(await banco.rpc('escolher_modelo', {
        p_etapa: etapa, p_tokens_estimados: tokens, p_evitar_familias: familias, p_ignorar_modelos: ignorados,
      }).maybeSingle<Modelo>(), 'escolher_modelo')
    },
    async reservarCota(modelo, tokens) {
      return conferir(await banco.rpc('reservar_cota', {
        p_modelo: modelo, p_tokens_estimados: tokens,
      }), 'reservar_cota') === true
    },
    async registrarExecucao(registro) {
      conferir(await banco.rpc('registrar_execucao', {
        p_modelo: registro.modelo, p_etapa: registro.etapa, p_material: registro.material, p_tarefa: registro.tarefa,
        p_tokens_estimados: registro.estimados, p_tokens_entrada: registro.entrada, p_tokens_saida: registro.saida,
        p_latencia_ms: registro.latencia, p_http_status: registro.status, p_sucesso: registro.sucesso,
        p_erro: registro.erro, p_bloquear_ate: registro.bloquearAte,
      }), 'registrar_execucao')
    },
    async proximaCota(etapa, tokens, modelo) {
      const resposta = modelo
        ? await banco.rpc('proxima_cota_provedor', { p_modelo: modelo, p_tokens: tokens })
        : await banco.rpc('proxima_cota_etapa', { p_etapa: etapa, p_tokens: tokens })
      return conferir(resposta, 'proxima_cota')
    },
    async adiarTarefa(tarefa, ate) {
      conferir(await banco.rpc('adiar_tarefa', {
        p_tarefa: tarefa, p_ate: ate, p_motivo: 'Aguardando cota do provedor.',
      }), 'adiar_tarefa')
    },
  }
}
