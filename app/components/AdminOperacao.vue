<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import type { MaterialAdmin } from '~/types/admin'

const props = defineProps<{
  prova: { id: string, banca: string | null, geracao_ativa: boolean, estilo_banca: string }
  materiais: MaterialAdmin[]
}>()
const emit = defineEmits<{ alterado: [] }>()
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const notas = ref(props.prova.estilo_banca)
const ocupada = ref(false)
const mensagem = ref('')
const erro = ref('')

interface EstiloAdmin {
  origem: 'gerada' | 'oficial'
  total: number
  media_enunciado: number
  media_alternativa: number | null
  negativas_pct: number
  casos_pct: number
  exemplos: number
  bancas_referencia: string[]
}

const estadosLote: Record<string, string> = { aberto: 'Aberto', concluido: 'Concluído', cancelado: 'Cancelado' }
const estadosTarefa: Record<string, string> = { pendente: 'Pendente', em_andamento: 'Em andamento', aguardando_cota: 'Aguardando cota' }
const limites = [
  { chave: 'limite_rpm', nome: 'Requisições por minuto' },
  { chave: 'limite_rpd', nome: 'Requisições por dia' },
  { chave: 'limite_tpd', nome: 'Tokens por dia' },
] as const
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const { data: dados, status, error: erroLeitura, refresh } = useAsyncData(
  computed(() => `admin:operacao:${perfil.value?.id}:${props.prova.id}`),
  async () => {
    if (!$supabase || perfil.value?.papel !== 'admin') return null
    const [lotes, tarefas, provedores, uso, execucoes, estilo, espaco] = await Promise.all([
      $supabase.from('lotes_geracao').select('id,status,criado_em,aprovadas,alvo_aprovadas').eq('prova_id', props.prova.id).order('criado_em', { ascending: false }).limit(10),
      $supabase.from('tarefas_geracao').select('id,status,assunto:assuntos(nome)').eq('prova_id', props.prova.id)
        .in('status', ['pendente', 'em_andamento', 'aguardando_cota']).order('proxima_execucao_em').order('id').limit(10)
        .returns<{ id: number, status: string, assunto: { nome: string } | null }[]>(),
      $supabase.from('provedores_modelo').select('id,provedor,modelo,ativo,prioridade,uso_producao_permitido,limite_rpm,limite_rpd,limite_tpd').order('prioridade').order('id'),
      $supabase.from('uso_provedor').select('provedor_modelo_id,dia,requisicoes,tokens,bloqueado_ate').order('dia', { ascending: false }).order('provedor_modelo_id').limit(24),
      $supabase.from('execucoes_modelo').select('id,provedor_modelo_id,sucesso,latencia_ms,criado_em').order('criado_em', { ascending: false }).limit(10),
      $supabase.rpc('estilo_admin', { p_prova: props.prova.id }),
      $supabase.rpc('espaco_admin').single<{ banco_bytes: number, arquivos_bytes: number }>(),
    ])
    if (lotes.error || tarefas.error || provedores.error || uso.error || execucoes.error || estilo.error || espaco.error) throw new Error('Não foi possível carregar a operação.')
    return { lotes: lotes.data, tarefas: tarefas.data, provedores: provedores.data, uso: uso.data,
      execucoes: execucoes.data, estilo: estilo.data as EstiloAdmin[], espaco: espaco.data }
  },
)
const oficiais = computed(() => dados.value?.estilo.find(linha => linha.origem === 'oficial'))

async function salvar(operacao: PromiseLike<{ data: unknown, error: { code: string } | null }>, sucesso: string) {
  if (ocupada.value) return false
  ocupada.value = true
  erro.value = ''
  mensagem.value = ''
  try {
    const resposta = await operacao
    if (resposta.error || !resposta.data) {
      erro.value = !resposta.error || resposta.error.code === '42501'
        ? 'Não foi possível confirmar a alteração. Confira o acesso e tente novamente.'
        : 'Não foi possível salvar. Confira os dados e tente novamente.'
      return false
    }
    emit('alterado')
    await refresh()
    mensagem.value = sucesso
    return true
  }
  finally {
    ocupada.value = false
  }
}

function reposicao(ativa: boolean) {
  if (!$supabase) return
  const operacao = $supabase.from('provas').update({ geracao_ativa: ativa }).eq('id', props.prova.id).select('id').maybeSingle()
  return salvar(operacao, ativa ? 'Reposição ligada.' : 'Reposição desligada.')
}

function salvarNotas() {
  if (!$supabase) return
  const operacao = $supabase.from('provas').update({ estilo_banca: notas.value }).eq('id', props.prova.id).select('id').maybeSingle()
  return salvar(operacao, 'Notas de estilo salvas.')
}

async function referencia(material: MaterialAdmin, evento: Event) {
  if (!$supabase) return
  const campo = evento.target as HTMLInputElement
  const ativa = campo.checked
  const operacao = $supabase.from('materiais').update({ estilo_referencia: ativa }).eq('id', material.id).eq('prova_id', props.prova.id).select('id').maybeSingle()
  if (!await salvar(operacao, 'Referência de estilo atualizada.')) campo.checked = material.estilo_referencia
}

function ativarProvedor(id: string, ativo: boolean) {
  if (!$supabase) return
  const operacao = $supabase.from('provedores_modelo').update({ ativo }).eq('id', id).eq('uso_producao_permitido', true).select('id').maybeSingle()
  return salvar(operacao, ativo ? 'Provedor ativado.' : 'Provedor desativado.')
}

function salvarLimites(id: string, evento: Event) {
  if (!$supabase) return
  const campos = new FormData(evento.target as HTMLFormElement)
  const prioridade = Number(campos.get('prioridade'))
  const cotas = Object.fromEntries(limites.map(({ chave }) => {
    const valor = campos.get(chave)
    return [chave, valor ? Number(valor) : null]
  }))
  const operacao = $supabase.from('provedores_modelo').update({ prioridade, ...cotas }).eq('id', id)
    .eq('uso_producao_permitido', true).select('id').maybeSingle()
  return salvar(operacao, 'Prioridade e limites salvos.')
}
</script>

<template>
  <Card class="gap-4 p-5">
    <h2 class="text-xl font-semibold">Reposição, estilo e provedores</h2>
    <p v-if="mensagem" role="status" class="text-sm">{{ mensagem }}</p>
    <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>

    <div class="space-y-2">
      <h3 class="font-medium">Reposição automática</h3>
      <p>Reposição {{ prova.geracao_ativa ? 'ligada' : 'desligada' }}.</p>
      <Button variant="outline" class="min-h-11" :disabled="ocupada" @click="reposicao(!prova.geracao_ativa)">
        {{ prova.geracao_ativa ? 'Desligar reposição' : 'Ligar reposição' }}
      </Button>
    </div>

    <div class="grid max-w-2xl gap-2">
      <h3 class="font-medium">Estilo da banca</h3>
      <form class="grid gap-2" @submit.prevent="salvarNotas">
        <label for="notas-estilo" class="text-sm">Notas de estilo</label>
        <textarea id="notas-estilo" v-model="notas" rows="3" class="w-full rounded-md border bg-background p-2" :disabled="ocupada" />
        <Button type="submit" variant="outline" class="min-h-11 justify-self-start" :disabled="ocupada || notas === prova.estilo_banca">Salvar notas</Button>
      </form>
      <h4 class="mt-2 text-sm font-medium">Cadernos de referência</h4>
      <p v-if="!materiais.length" class="text-sm text-muted-foreground">Nenhum caderno cadastrado nesta prova.</p>
      <label v-for="material in materiais" :key="material.id" class="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" class="size-4 shrink-0 accent-primary" :checked="material.estilo_referencia" :disabled="ocupada" @change="referencia(material, $event)">
        Usar {{ material.titulo }} como referência
      </label>
    </div>

    <p v-if="status === 'pending'" role="status" class="text-sm text-muted-foreground">Carregando fila e provedores…</p>
    <div v-else-if="erroLeitura">
      <p role="alert">Não foi possível carregar a fila e os provedores.</p>
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </div>
    <template v-else-if="dados">
      <div class="space-y-3">
        <h3 class="font-medium">Comparação de estilo</h3>
        <p v-if="!oficiais?.exemplos" class="text-sm text-muted-foreground">Sem exemplos da banca — qualidade de estilo reduzida.</p>
        <p v-else-if="oficiais.bancas_referencia.length" class="text-sm">
          Referências de estilo
          <span v-for="banca in oficiais.bancas_referencia" :key="banca" class="ml-1 inline-block rounded-md bg-muted px-2 py-1">
            {{ banca }}{{ banca.trim().toLowerCase() !== prova.banca?.trim().toLowerCase() ? ' (provisório)' : '' }}
          </span>
        </p>
        <p v-else class="text-sm text-muted-foreground">Há exemplos oficiais disponíveis. A banca não foi informada nos cadernos.</p>
        <p v-if="!dados.estilo.length" class="text-sm text-muted-foreground">Aprove questões oficiais ou geradas para ver as medidas.</p>
        <div v-else class="grid gap-3 sm:grid-cols-2">
          <div v-for="linha in dados.estilo" :key="linha.origem" class="space-y-2 rounded-lg border p-3 text-sm">
            <h4 class="font-medium">{{ linha.origem === 'oficial' ? 'Oficiais' : 'Geradas' }} · {{ linha.total }} aprovadas</h4>
            <dl class="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1">
              <dt>Enunciado médio</dt><dd>{{ numero.format(linha.media_enunciado) }} caracteres</dd>
              <dt>Alternativa média</dt><dd>{{ linha.media_alternativa === null ? '—' : `${numero.format(linha.media_alternativa)} caracteres` }}</dd>
              <dt>Incorreta ou exceto</dt><dd>{{ numero.format(linha.negativas_pct) }}%</dd>
              <dt>Indício de caso clínico</dt><dd>{{ numero.format(linha.casos_pct) }}%</dd>
            </dl>
          </div>
        </div>
      </div>
      <div class="space-y-2">
        <h3 class="font-medium">Fila de geração</h3>
        <p v-if="!dados.tarefas.length" class="text-sm text-muted-foreground">Nenhuma tarefa aguardando ou em execução.</p>
        <ul v-else class="space-y-2 text-sm">
          <li v-for="tarefa in dados.tarefas" :key="tarefa.id">{{ tarefa.assunto?.nome ?? 'Assunto indisponível' }} · {{ estadosTarefa[tarefa.status] }}</li>
        </ul>
        <h3 class="font-medium">Lotes de reposição recentes</h3>
        <p v-if="!dados.lotes.length" class="text-sm text-muted-foreground">Nenhum lote de reposição.</p>
        <ul v-else class="space-y-2 text-sm">
          <li v-for="lote in dados.lotes" :key="lote.id">{{ estadosLote[lote.status] ?? 'Encerrado' }} · {{ lote.aprovadas }} de {{ lote.alvo_aprovadas }} sugestões registradas</li>
        </ul>
      </div>
      <div class="space-y-2">
        <h3 class="font-medium">Provedores</h3>
        <p v-if="!dados.provedores.length" class="text-sm text-muted-foreground">Nenhum provedor cadastrado.</p>
        <ul v-else class="grid gap-3 sm:grid-cols-2">
          <li v-for="modelo in dados.provedores" :key="modelo.id" class="min-w-0 space-y-2 rounded-lg border p-3 text-sm">
            <p class="wrap-anywhere font-medium">{{ modelo.provedor }} · {{ modelo.modelo }}</p>
            <p class="text-muted-foreground">Prioridade {{ modelo.prioridade }} · {{ modelo.ativo ? 'Ativo' : 'Desativado' }}</p>
            <p v-if="modelo.limite_rpm || modelo.limite_rpd || modelo.limite_tpd" class="text-muted-foreground">
              {{ modelo.limite_rpm ?? '—' }} req./min · {{ modelo.limite_rpd ?? '—' }} req./dia · {{ modelo.limite_tpd ?? '—' }} tokens/dia
            </p>
            <Button v-if="modelo.uso_producao_permitido" variant="outline" class="min-h-11" :disabled="ocupada" :aria-label="`${modelo.ativo ? 'Desativar' : 'Ativar'} ${modelo.modelo}`" @click="ativarProvedor(modelo.id, !modelo.ativo)">
              {{ modelo.ativo ? 'Desativar' : 'Ativar' }}
            </Button>
            <p v-else class="text-muted-foreground">Disponível apenas para avaliação.</p>
            <details v-if="modelo.uso_producao_permitido">
              <summary class="flex min-h-11 cursor-pointer items-center underline underline-offset-4">Ajustar prioridade e limites</summary>
              <form class="grid gap-2" @submit.prevent="salvarLimites(modelo.id, $event)">
                <label class="grid gap-1">Prioridade
                  <input name="prioridade" type="number" min="0" max="2147483647" required :value="modelo.prioridade" class="min-h-11 min-w-0 rounded-md border bg-background px-2">
                </label>
                <label v-for="limite in limites" :key="limite.chave" class="grid gap-1">{{ limite.nome }}
                  <input :name="limite.chave" type="number" min="1" max="2147483647" :value="modelo[limite.chave] ?? ''" class="min-h-11 min-w-0 rounded-md border bg-background px-2">
                </label>
                <Button type="submit" variant="outline" class="min-h-11 justify-self-start" :disabled="ocupada">Salvar limites</Button>
              </form>
            </details>
          </li>
        </ul>
      </div>
      <div class="space-y-2 text-sm">
        <h3 class="text-base font-medium">Espaço do projeto</h3>
        <p>Banco · {{ numero.format(dados.espaco.banco_bytes / 1_000_000) }} MB</p>
        <p>Storage do projeto · {{ numero.format(dados.espaco.arquivos_bytes / 1_000_000) }} MB</p>
        <p v-if="dados.espaco.banco_bytes >= 400_000_000 || dados.espaco.arquivos_bytes >= 900_000_000" role="status" class="text-destructive">O uso de espaço atingiu o limite de alerta.</p>
      </div>
      <div class="space-y-2 text-sm">
        <h3 class="text-base font-medium">Uso recente</h3>
        <p v-if="!dados.uso.length" class="text-muted-foreground">Nenhum uso de provedor registrado.</p>
        <ul v-else class="space-y-2">
          <li v-for="linha in dados.uso" :key="`${linha.provedor_modelo_id}:${linha.dia}`" class="wrap-anywhere">
            <time :datetime="linha.dia">{{ linha.dia.split('-').reverse().join('/') }}</time> · {{ linha.provedor_modelo_id }} · {{ linha.requisicoes }} requisições · {{ linha.tokens }} tokens
            <span v-if="linha.bloqueado_ate && new Date(linha.bloqueado_ate) > new Date()"> · Cota pausada</span>
          </li>
        </ul>
        <h4 class="font-medium">Últimas execuções</h4>
        <p v-if="!dados.execucoes.length" class="text-muted-foreground">Nenhuma execução registrada.</p>
        <ul v-else class="space-y-2">
          <li v-for="execucao in dados.execucoes" :key="execucao.id" class="wrap-anywhere">
            {{ execucao.provedor_modelo_id ?? 'Sem modelo' }} · {{ execucao.sucesso ? 'Concluída' : 'Falhou' }}<span v-if="execucao.latencia_ms != null"> · {{ execucao.latencia_ms }} ms</span>
          </li>
        </ul>
      </div>
    </template>
  </Card>
</template>
