<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { dataPeriodo, taxaPercentual } from '~/lib/apresentacao-desempenho'

interface Resumo {
  respondidas: number
  acertos: number
  taxa: number | null
  estoque_disponivel: number
}

interface Desempenho {
  assunto_id: string
  codigo: string
  nome: string
  total: number
  acertos: number
  taxa: number | null
  taxa_suavizada: number
}

interface Periodo {
  periodo: string
  total: number
  acertos: number
  taxa: number
}

useHead({ title: 'Gráficos · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const prova = computed(() => estado.value?.onboarding.prova_id)
const chave = computed(() => `${perfil.value?.id}:${prova.value}`)
const { data: painel, status, error, refresh } = useAsyncData(
  computed(() => `desempenho:${chave.value}`),
  async () => {
    if (!$supabase || !prova.value) return null
    const id = prova.value
    const resumo = await $supabase.rpc('resumo_estudo', { p_prova: id }).single<Resumo>()
    if (resumo.error) throw resumo.error
    if (!resumo.data.respondidas) return { resumo: resumo.data, desempenho: [], fracos: [], assuntos: [] }
    const [desempenho, fracos, assuntos] = await Promise.all([
      $supabase.rpc('desempenho_por_assunto', { p_prova: id, p_nivel: 1 }),
      $supabase.rpc('assuntos_mais_fracos', { p_prova: id, p_min_respostas: 5, p_limite: 5 }),
      $supabase.from('assuntos').select('id,pai_id,codigo,nome').eq('prova_id', id).order('codigo'),
    ])
    if (desempenho.error || fracos.error || assuntos.error) throw new Error('Não foi possível carregar as métricas.')
    return {
      resumo: resumo.data, desempenho: desempenho.data as Desempenho[],
      fracos: fracos.data as (Omit<Desempenho, 'taxa_suavizada'> & { wilson_sup: number })[], assuntos: assuntos.data,
    }
  },
)

const ramo = ref<Desempenho>()
const selecionado = ref('')
const granularidade = ref<'semana' | 'dia'>('semana')
const comRespostas = computed(() => Boolean(painel.value?.resumo.respondidas))
watch(chave, () => {
  ramo.value = undefined
  selecionado.value = ''
})

function temSubassuntos(id: string) {
  return painel.value?.assuntos.some(assunto => assunto.pai_id === id) ?? false
}

const { data: subassuntos, status: statusRamo, error: erroRamo, refresh: atualizarRamo } = useAsyncData(
  computed(() => `desempenho:ramo:${chave.value}:${ramo.value?.assunto_id}`),
  async () => {
    if (!$supabase || !prova.value || !ramo.value) return []
    const pai = ramo.value.assunto_id
    const { data, error } = await $supabase.rpc('desempenho_por_assunto', { p_prova: prova.value, p_nivel: 2 })
    if (error) throw error
    const filhos = new Set(painel.value?.assuntos.filter(item => item.pai_id === pai).map(item => item.id))
    return (data as Desempenho[]).filter(item => filhos.has(item.assunto_id))
  },
)
const linhas = computed(() => ramo.value ? subassuntos.value ?? [] : painel.value?.desempenho ?? [])
const barras = computed(() => linhas.value.filter(item => item.total > 0))
function abrirRamo(indice: number) {
  const linha = barras.value[indice]
  if (linha && !ramo.value && temSubassuntos(linha.assunto_id)) ramo.value = linha
}

const { data: evolucao, status: statusEvolucao, error: erroEvolucao, refresh: atualizarEvolucao } = useAsyncData(
  computed(() => `desempenho:evolucao:${chave.value}:${comRespostas.value}:${granularidade.value}:${selecionado.value}`),
  async () => {
    if (!$supabase || !prova.value || !comRespostas.value) return []
    const { data, error } = await $supabase.rpc('evolucao_desempenho', {
      p_prova: prova.value, p_granularidade: granularidade.value, p_assunto: selecionado.value || null,
    })
    if (error) throw error
    return data as Periodo[]
  },
)
const periodos = computed(() => evolucao.value ?? [])
</script>

<template>
  <PaginaEstudo titulo="Gráficos">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando desempenho…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar seu desempenho.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <template v-else-if="!painel?.resumo.respondidas">
      <EstadoVazio titulo="Responda algumas questões para ver seu desempenho." />
      <div aria-hidden="true" class="grid grid-cols-2 gap-3">
        <div v-for="n in 4" :key="n" class="h-23 rounded-xl border bg-muted" />
      </div>
    </template>
    <template v-else>
      <Card class="gap-4 rounded-xl p-4 sm:p-5">
        <h2 class="text-xl font-semibold">Resumo da prova</h2>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt class="text-muted-foreground">Respondidas</dt><dd class="text-xl font-semibold">{{ painel.resumo.respondidas }}</dd></div>
          <div><dt class="text-muted-foreground">Acertos</dt><dd class="text-xl font-semibold">{{ painel.resumo.acertos }}</dd></div>
          <div><dt class="text-muted-foreground">Taxa de acerto</dt><dd class="text-xl font-semibold">{{ taxaPercentual(painel.resumo.taxa) }}</dd></div>
          <div><dt class="text-muted-foreground">Estoque disponível</dt><dd class="text-xl font-semibold">{{ painel.resumo.estoque_disponivel }}</dd></div>
        </dl>
        <dl v-if="estado" class="grid grid-cols-2 gap-3 border-t pt-3 text-sm sm:grid-cols-4">
          <div><dt class="text-muted-foreground">Respondidas hoje</dt><dd>{{ estado.dia.respondidas_hoje }}</dd></div>
          <div><dt class="text-muted-foreground">Sequência</dt><dd>{{ estado.dia.sequencia }} {{ estado.dia.sequencia === 1 ? 'dia' : 'dias' }}</dd></div>
          <div><dt class="text-muted-foreground">XP total</dt><dd>{{ estado.dia.xp_total }}</dd></div>
          <div><dt class="text-muted-foreground">Nível</dt><dd>{{ estado.dia.nivel }}</dd></div>
        </dl>
      </Card>

      <Card class="min-w-0 gap-4 rounded-xl p-4 sm:p-5">
        <h2 class="text-xl font-semibold">Acerto por assunto</h2>
        <div v-if="ramo" class="flex flex-wrap items-center gap-2">
          <Button variant="outline" class="min-h-11" @click="ramo = undefined">Todos os assuntos</Button>
          <h3 class="wrap-anywhere font-medium">{{ ramo.nome }}</h3>
        </div>
        <p v-if="ramo && statusRamo === 'pending'" role="status">Carregando subassuntos…</p>
        <div v-else-if="ramo && erroRamo" class="space-y-2">
          <p role="alert">Não foi possível carregar os subassuntos.</p>
          <Button variant="outline" class="min-h-11" @click="atualizarRamo()">Tentar novamente</Button>
        </div>
        <template v-else>
          <LazyGraficoDesempenho v-if="barras.length" tipo="bar" :rotulos="barras.map(item => item.codigo)" :valores="barras.map(item => item.taxa)" @selecionar="abrirRamo" />
          <p v-else class="text-sm text-muted-foreground">Ainda não há respostas nestes assuntos.</p>
          <table v-if="linhas.length" class="w-full table-fixed text-left text-xs sm:text-sm">
            <caption class="sr-only">Acertos e taxas por assunto</caption>
            <thead class="border-b"><tr><th scope="col" class="w-[42%] py-2">Assunto</th><th scope="col" class="py-2">Acertos</th><th scope="col" class="py-2">Taxa</th><th scope="col" class="w-[21%] py-2">Suavizada</th></tr></thead>
            <tbody class="divide-y">
              <tr v-for="item in linhas" :key="item.assunto_id">
                <th scope="row" class="wrap-anywhere py-2 pr-1 font-medium">
                  <button v-if="!ramo && temSubassuntos(item.assunto_id)" type="button" class="min-h-11 text-left underline underline-offset-2" @click="ramo = item">{{ item.codigo }} · {{ item.nome }}</button>
                  <span v-else>{{ item.codigo }} · {{ item.nome }}</span>
                </th>
                <td>{{ item.acertos }}/{{ item.total }}</td><td>{{ item.taxa === null ? '—' : taxaPercentual(item.taxa) }}</td><td>{{ item.total ? taxaPercentual(item.taxa_suavizada) : '—' }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="barras.length" class="text-xs text-muted-foreground">A taxa suavizada reduz o peso de amostras pequenas.</p>
        </template>
      </Card>

      <Card class="min-w-0 gap-4 rounded-xl p-4 sm:p-5">
        <h2 class="text-xl font-semibold">Evolução dos acertos</h2>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="grid gap-1 text-sm">Período
            <select v-model="granularidade" class="min-h-11 min-w-0 rounded-md border bg-background px-2">
              <option value="semana">Por semana</option><option value="dia">Por dia</option>
            </select>
          </label>
          <label class="grid min-w-0 gap-1 text-sm">Assunto da evolução
            <select v-model="selecionado" class="min-h-11 w-full min-w-0 rounded-md border bg-background px-2">
              <option value="">Todos os assuntos</option>
              <option v-for="item in painel.assuntos" :key="item.id" :value="item.id">{{ item.codigo }} · {{ item.nome }}</option>
            </select>
          </label>
        </div>
        <p v-if="statusEvolucao === 'pending'" role="status">Carregando evolução…</p>
        <div v-else-if="erroEvolucao" class="space-y-2"><p role="alert">Não foi possível carregar a evolução.</p><Button variant="outline" class="min-h-11" @click="atualizarEvolucao()">Tentar novamente</Button></div>
        <p v-else-if="!periodos.length" role="status" class="text-sm text-muted-foreground">Sem respostas para este filtro.</p>
        <template v-else>
          <LazyGraficoDesempenho tipo="line" :rotulos="periodos.map(item => dataPeriodo(item.periodo))" :valores="periodos.map(item => item.taxa)" />
          <details class="text-sm">
            <summary class="flex min-h-11 cursor-pointer items-center underline underline-offset-2">Ver valores por período</summary>
            <table class="w-full table-fixed text-left">
              <caption class="sr-only">Acertos por período</caption>
              <thead class="border-b"><tr><th scope="col" class="py-2">{{ granularidade === 'semana' ? 'Semana de' : 'Dia' }}</th><th scope="col">Acertos</th><th scope="col">Taxa</th></tr></thead>
              <tbody class="divide-y"><tr v-for="item in periodos" :key="item.periodo"><th scope="row" class="py-2 font-medium"><time :datetime="item.periodo">{{ dataPeriodo(item.periodo) }}</time></th><td>{{ item.acertos }}/{{ item.total }}</td><td>{{ taxaPercentual(item.taxa) }}</td></tr></tbody>
            </table>
          </details>
        </template>
      </Card>

      <Card class="gap-4 rounded-xl p-4 sm:p-5">
        <h2 class="text-xl font-semibold">Assuntos mais fracos</h2>
        <p v-if="!painel.fracos.length" class="text-sm text-muted-foreground">Responda pelo menos cinco questões em um assunto para receber uma indicação.</p>
        <ol v-else class="space-y-3">
          <li v-for="item in painel.fracos" :key="item.assunto_id" class="rounded-lg border p-3">
            <p class="wrap-anywhere font-medium">{{ item.codigo }} · {{ item.nome }}</p>
            <p class="text-sm text-muted-foreground">{{ taxaPercentual(item.taxa) }} · {{ item.acertos }} de {{ item.total }} acertos</p>
          </li>
        </ol>
      </Card>
    </template>
  </PaginaEstudo>
</template>
