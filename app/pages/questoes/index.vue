<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { estadoQuestao } from '~/lib/estado-questoes'
import { lembretesEstudo, progressoEstudo } from '~/lib/progresso-estudo'

useHead({ title: 'Questões · Estudos da Julia' })
const { estado, carregar } = useEstadoApp()
const { online, dados, baixando, aviso, baixar } = useEstudoOffline()
const router = useRouter()
async function abrirPacote() {
  if (await baixar(modo.value === 'prova_real' ? 'prova_real' : 'novas')) await router.push('/estudo-offline')
}
const { perfil } = useAcesso()
const { $supabase } = useNuxtApp()
const rota = useRoute()
const modo = ref<'novas' | 'treino' | 'prova_real'>(rota.query.modo === 'treino' || rota.query.modo === 'prova_real' ? rota.query.modo : 'novas')
const assunto = ref(typeof rota.query.assunto === 'string' ? rota.query.assunto : '')
const meta = ref(20)
const alterandoMeta = ref(false)
const salvandoMeta = ref(false)
const mensagemMeta = ref('')
const sequencias = { garantida_hoje: 'Garantida hoje', em_risco: 'Em risco', protegida: 'Protegida', perdida: 'Perdida', sem_sequencia: 'Sem sequência' }
const modos = [
  { id: 'novas', nome: 'Novas' },
  { id: 'treino', nome: 'Treino' },
  { id: 'prova_real', nome: 'Prova real' },
] as const
const progresso = computed(() => progressoEstudo(estado.value?.dia.respondidas_hoje ?? 0, estado.value?.dia.meta ?? 20))
const etapa = computed(() => estado.value && estadoQuestao(estado.value.onboarding, estado.value.dia))
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: assuntos, error: erroAssuntos } = useAsyncData(computed(() => `estudo:assuntos:${perfil.value?.id}:${prova.value}`), async () => {
  if (!$supabase || !prova.value) return []
  const { data, error } = await $supabase.from('assuntos').select('id,codigo,nome').eq('prova_id', prova.value).eq('ativo', true).order('codigo')
  if (error) throw error
  return data
})
const filtro = computed(() => assuntos.value?.some(item => item.id === assunto.value) ? assunto.value : null)
async function salvarMeta() {
  if (!$supabase || salvandoMeta.value) return
  salvandoMeta.value = true
  try {
    const { error } = await $supabase.rpc('definir_meta_diaria', { p_meta: meta.value })
    mensagemMeta.value = error ? 'Não foi possível alterar a meta. Tente novamente.' : 'Meta atualizada.'
    if (!error) {
      alterandoMeta.value = false
      await carregar()
    }
  }
  finally { salvandoMeta.value = false }
}
const consulta = computed(() => {
  if (modo.value === 'treino') return estado.value?.dia.treino_pendentes ? prova.value : null
  if (modo.value === 'prova_real') {
    return estado.value?.onboarding.provas_anteriores && estado.value.dia.restantes_novas ? prova.value : null
  }
  return etapa.value === 'disponiveis' || etapa.value === 'precarga' ? prova.value : null
})
const { data: fila, status, error, refresh } = useAsyncData(
  computed(() => `fila:${perfil.value?.id}:${consulta.value}:${modo.value}:${filtro.value}:${estado.value?.dia.respondidas_hoje}`),
  async () => {
    if (!$supabase || !consulta.value) return { id: null }
    const { data, error } = await $supabase.rpc('proximas_questoes', {
      p_prova: consulta.value, p_modo: modo.value, p_n: 1, p_assunto: filtro.value,
    }).maybeSingle<{ id: string }>()
    if (error) throw error
    return data ?? { id: null }
  },
)
</script>

<template>
  <PaginaEstudo titulo="Questões">
    <template #topo>
      <Card v-if="estado" class="gap-4 rounded-2xl bg-card p-5 sm:p-6">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Meta de hoje</h2>
          <span class="text-sm text-muted-foreground">{{ estado.dia.respondidas_hoje }} de {{ estado.dia.meta }} respostas</span>
        </div>
        <div
          role="progressbar" aria-label="Progresso da meta de hoje" :aria-valuemin="0" :aria-valuemax="progresso.maximo" :aria-valuenow="progresso.valor"
          class="grid size-16 place-items-center rounded-full" :style="{ background: `conic-gradient(var(--primary) ${100 * progresso.valor / progresso.maximo}%, var(--muted) 0)` }"
        >
          <span aria-hidden="true" class="grid size-12 place-items-center rounded-full bg-card text-xs font-semibold">{{ progresso.valor }}/{{ progresso.maximo }}</span>
        </div>
        <dl class="grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt class="text-muted-foreground">Sequência</dt>
            <dd class="flex items-center gap-1.5 font-medium">
              <FogoSequencia :aceso="estado.dia.sequencia > 0" :animar="estado.dia.sequencia_status === 'garantida_hoje'" />
              {{ estado.dia.sequencia }} {{ estado.dia.sequencia === 1 ? 'dia' : 'dias' }}
            </dd>
          </div>
          <div><dt class="text-muted-foreground">Nível</dt><dd class="font-medium">{{ estado.dia.nivel }}</dd></div>
          <div><dt class="text-muted-foreground">XP</dt><dd class="font-medium">{{ estado.dia.xp_total }}</dd></div>
        </dl>
        <p class="text-sm text-muted-foreground">{{ sequencias[estado.dia.sequencia_status] }} · Proteções: {{ estado.dia.protecoes }}</p>
        <progress aria-label="XP no nível atual" class="h-2 w-full accent-primary" :max="Math.max(1, estado.dia.xp_proximo_nivel)" :value="estado.dia.xp_nivel_atual" />
        <p v-if="estado.onboarding.tem_prova" class="text-sm text-muted-foreground">
          Novas hoje: {{ estado.dia.novas_hoje }} de {{ estado.dia.limite_novas }}
        </p>
        <p class="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">{{ lembretesEstudo[estado.dia.lembrete] }}</p>
        <Button v-if="estado.onboarding.tem_prova && !alterandoMeta" type="button" variant="outline" class="min-h-11 self-start" @click="meta = estado.dia.meta; alterandoMeta = true; mensagemMeta = ''">Alterar meta</Button>
        <form v-else-if="estado.onboarding.tem_prova" class="flex flex-wrap items-end gap-2" @submit.prevent="salvarMeta">
          <div class="flex w-full flex-wrap gap-2" role="group" aria-label="Sugestões de meta">
            <Button v-for="sugestao in [5, 10, 20, 30]" :key="sugestao" type="button" variant="outline" class="min-h-11 min-w-11" :aria-pressed="meta === sugestao" @click="meta = sugestao">{{ sugestao }}</Button>
          </div>
          <label class="grid gap-1 text-sm">Meta diária
            <input v-model.number="meta" type="number" required min="1" max="100" class="min-h-11 w-32 rounded-md border bg-background px-2">
          </label>
          <Button type="submit" class="min-h-11" :disabled="salvandoMeta">Salvar meta</Button>
          <Button type="button" variant="outline" class="min-h-11" :disabled="salvandoMeta" @click="alterandoMeta = false">Cancelar</Button>
        </form>
        <p v-if="mensagemMeta" role="status">{{ mensagemMeta }}</p>
        <NuxtLink v-if="estado.onboarding.tem_prova" to="/conquistas" class="flex min-h-11 w-fit items-center text-sm font-semibold text-primary underline underline-offset-4">
          Ver conquistas
        </NuxtLink>
      </Card>
    </template>

    <template v-if="estado">
      <div v-if="estado.onboarding.tem_prova" class="flex flex-wrap gap-2">
        <Button v-if="online && estado.dia.restantes_novas" variant="outline" class="min-h-11" :disabled="baixando" @click="abrirPacote">
          {{ baixando ? 'Baixando pacote…' : 'Baixar questões para estudar offline' }}
        </Button>
        <Button as-child variant="outline" class="min-h-11">
          <NuxtLink to="/estudo-offline">Estudo offline{{ dados?.questoes.length ? ` (${dados.questoes.length})` : '' }}</NuxtLink>
        </Button>
        <p v-if="aviso" role="status" class="w-full text-sm text-muted-foreground">{{ aviso }}</p>
      </div>
      <div role="group" aria-label="Modo de estudo" class="grid grid-cols-3 gap-2">
        <Button
          v-for="item in modos" :key="item.id" class="min-h-11"
          :variant="modo === item.id ? 'default' : 'outline'" :aria-pressed="modo === item.id" @click="modo = item.id"
        >
          {{ item.nome }}<span v-if="item.id === 'treino' && estado.dia.treino_pendentes" class="tabular-nums">{{ estado.dia.treino_pendentes }}</span>
        </Button>
      </div>
      <label v-if="assuntos?.length" class="grid gap-2 text-sm">Assunto
        <select v-model="assunto" class="min-h-11 w-full min-w-0 rounded-md border bg-background px-2">
          <option value="">Todos os assuntos</option>
          <option v-for="item in assuntos" :key="item.id" :value="item.id">{{ item.codigo }} {{ item.nome }}</option>
        </select>
      </label>
      <p v-if="erroAssuntos" role="status" class="text-sm text-muted-foreground">Não foi possível carregar o filtro de assuntos.</p>
      <EstadoVazio v-if="modo === 'treino' && estado.dia.treino_pendentes === 0" titulo="Nada para revisar." frase="Você não tem questões erradas pendentes." />
      <EstadoVazio v-else-if="modo === 'prova_real' && estado.onboarding.provas_anteriores === 0" titulo="Ainda não há provas anteriores.">
        <Button v-if="perfil?.papel === 'admin'" as-child variant="outline" class="min-h-11"><NuxtLink to="/materiais">Abrir materiais</NuxtLink></Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas' && etapa === 'sem_edital'" titulo="O edital ainda não foi cadastrado.">
        <Button v-if="perfil?.papel === 'admin'" as-child variant="outline" class="min-h-11"><NuxtLink to="/admin/onboarding">Ir para importação do edital</NuxtLink></Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas' && etapa === 'sem_material'" titulo="Aguardando os materiais.">
        <Button v-if="perfil?.papel === 'admin'" as-child variant="outline" class="min-h-11"><NuxtLink to="/admin/onboarding">Ver próximo passo</NuxtLink></Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="estado.dia.restantes_novas === 0 && modo !== 'treino'" :titulo="`Você fez as ${estado.dia.limite_novas} questões novas de hoje.`" frase="Faça o Treino ou volte amanhã.">
        <Button v-if="estado.dia.treino_pendentes > 0" variant="outline" class="min-h-11" @click="modo = 'treino'">Abrir Treino</Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="status === 'pending'" titulo="Carregando questões…" />
      <EstadoVazio v-else-if="error" titulo="Não foi possível carregar as questões.">
        <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="fila?.id" titulo="Você tem questões disponíveis.">
        <Button as-child class="min-h-11"><NuxtLink :to="{ path: `/questoes/${fila.id}`, query: { modo, assunto: filtro } }">Abrir questão</NuxtLink></Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas' && etapa === 'precarga'" titulo="Ainda não há questões aprovadas.">
        <Button v-if="perfil?.papel === 'admin'" as-child variant="outline" class="min-h-11">
          <NuxtLink to="/admin#importacao">Importar lotes ou revisar pendências</NuxtLink>
        </Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="filtro" titulo="Nenhuma questão disponível neste assunto.">
        <Button variant="outline" class="min-h-11" @click="assunto = ''">Ver todos os assuntos</Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas'" titulo="Você respondeu todas as questões disponíveis." frase="Novas estão a caminho.">
        <Button v-if="estado.dia.treino_pendentes" variant="outline" class="min-h-11" @click="modo = 'treino'">Abrir Treino</Button>
        <Button v-if="estado.onboarding.provas_anteriores" variant="outline" class="min-h-11" @click="modo = 'prova_real'">Ver Prova real</Button>
      </EstadoVazio>
      <EstadoVazio v-else titulo="Nenhuma questão disponível neste modo." />
    </template>
  </PaginaEstudo>
</template>
