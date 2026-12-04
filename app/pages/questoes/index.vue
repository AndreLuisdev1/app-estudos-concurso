<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { estadoQuestao } from '~/lib/estado-questoes'

useHead({ title: 'Questões · Estudos da Julia' })
const { estado } = useEstadoApp()
const { perfil } = useAcesso()
const { $supabase } = useNuxtApp()
const modo = ref<'novas' | 'treino' | 'prova_real'>('novas')
const modos = [
  { id: 'novas', nome: 'Novas' },
  { id: 'treino', nome: 'Treino' },
  { id: 'prova_real', nome: 'Prova real' },
] as const
const lembretes = {
  comece_hoje: 'Comece com uma questão quando houver conteúdo disponível.',
  meta_pendente: 'Ainda dá tempo de cumprir sua meta de hoje.',
  faca_treino: 'Você pode continuar estudando no Treino.',
  meta_cumprida: 'Meta de hoje cumprida!',
}
const etapa = computed(() => estado.value && estadoQuestao(estado.value.onboarding, estado.value.dia))
const prova = computed(() => estado.value?.onboarding.prova_id)
const consulta = computed(() => {
  if (modo.value === 'treino') return estado.value?.dia.treino_pendentes ? prova.value : null
  if (modo.value === 'prova_real') {
    return estado.value?.onboarding.provas_anteriores && estado.value.dia.restantes_novas ? prova.value : null
  }
  return etapa.value === 'disponiveis' || etapa.value === 'precarga' ? prova.value : null
})
const { data: fila, status, error, refresh } = useAsyncData(
  computed(() => `fila:${perfil.value?.id}:${consulta.value}:${modo.value}`),
  async () => {
    if (!$supabase || !consulta.value) return { id: null }
    const { data, error } = await $supabase.rpc('proximas_questoes', {
      p_prova: consulta.value, p_modo: modo.value, p_n: 1,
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
        <progress
          aria-label="Progresso da meta de hoje"
          class="h-2 w-full accent-primary" :max="estado.dia.meta" :value="estado.dia.respondidas_hoje"
        />
        <dl class="grid grid-cols-3 gap-2 text-sm">
          <div><dt class="text-muted-foreground">Sequência</dt><dd class="font-medium">{{ estado.dia.sequencia }} dias</dd></div>
          <div><dt class="text-muted-foreground">Nível</dt><dd class="font-medium">{{ estado.dia.nivel }}</dd></div>
          <div><dt class="text-muted-foreground">XP</dt><dd class="font-medium">{{ estado.dia.xp_total }}</dd></div>
        </dl>
        <p v-if="estado.onboarding.tem_prova" class="text-sm text-muted-foreground">
          Novas hoje: {{ estado.dia.novas_hoje }} de {{ estado.dia.limite_novas }}
        </p>
        <p class="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">{{ lembretes[estado.dia.lembrete] }}</p>
        <NuxtLink v-if="estado.onboarding.tem_prova" to="/conquistas" class="flex min-h-11 w-fit items-center text-sm font-semibold text-primary underline underline-offset-4">
          Ver conquistas
        </NuxtLink>
      </Card>
    </template>

    <template v-if="estado">
      <div role="group" aria-label="Modo de estudo" class="grid grid-cols-3 gap-2">
        <Button
          v-for="item in modos" :key="item.id" class="min-h-11"
          :variant="modo === item.id ? 'default' : 'outline'" :aria-pressed="modo === item.id" @click="modo = item.id"
        >
          {{ item.nome }}
        </Button>
      </div>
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
        <Button as-child class="min-h-11"><NuxtLink :to="`/questoes/${fila.id}`">Abrir questão</NuxtLink></Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas' && etapa === 'precarga'" titulo="Ainda não há questões aprovadas.">
        <Button v-if="perfil?.papel === 'admin'" as-child variant="outline" class="min-h-11">
          <NuxtLink to="/admin#importacao">Importar lotes ou revisar pendências</NuxtLink>
        </Button>
      </EstadoVazio>
      <EstadoVazio v-else-if="modo === 'novas'" titulo="Você respondeu todas as questões disponíveis." frase="Novas estão a caminho." />
      <EstadoVazio v-else titulo="Nenhuma questão disponível neste modo." />
    </template>
  </PaginaEstudo>
</template>
