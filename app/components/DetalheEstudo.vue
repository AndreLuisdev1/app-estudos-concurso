<script setup lang="ts">
import { CircleCheck, CircleX } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { titulosConquistas } from '~/utils/avatares-conquistas'

const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado, carregar } = useEstadoApp()
const rota = useRoute()
const id = computed(() => String(rota.params.id))
const prova = computed(() => estado.value?.onboarding.prova_id)
interface Resultado {
  correta: boolean
  gabarito: string
  xp_ganho: number
  nivel: number
  sequencia: number
  meta_cumprida_hoje: boolean
  conquistas: string[]
}

interface Questao {
  origem: string
  material_id: string | null
  numero_original: number | null
  enunciado: string
  alternativas: { letra: string, texto: string }[]
  justificativa: string
  questao_citacoes: { id: number, citacao: string, pagina: number | null, material_id: string | null, verificada: boolean, materiais: { titulo: string, storage_path: string | null } | null }[]
}

const modo = computed(() => rota.query.modo === 'prova_real' ? 'prova_real' : rota.query.modo === 'treino' ? 'refazer' : 'nova')
const voltar = computed(() => ({ path: '/questoes', query: { modo: rota.query.modo, assunto: rota.query.assunto } }))
const { data: questao, status, error, refresh } = useAsyncData(
  computed(() => `detalhe:${perfil.value?.id}:${prova.value}:questoes:${id.value}`),
  async () => {
    if (!$supabase || !prova.value || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.value)) return null

    const { data, error } = await $supabase.from('questoes')
      .select('origem,material_id,numero_original,enunciado,alternativas,justificativa,questao_citacoes(id,citacao,pagina,material_id,verificada,materiais(titulo,storage_path))')
      .eq('prova_id', prova.value).eq('id', id.value).eq('status', 'aprovada').maybeSingle<Questao>()
    if (error) throw error
    return data
  },
)
const paginaOficial = computed(() => {
  const atual = questao.value
  if (atual?.origem !== 'oficial' || !atual.material_id || !atual.numero_original) return null
  const fonte = atual.questao_citacoes.find(citacao =>
    citacao.verificada && citacao.material_id === atual.material_id && citacao.pagina && citacao.materiais?.storage_path,
  )
  if (fonte?.pagina && fonte.materiais?.storage_path) {
    return { pagina: fonte.pagina, caminho: fonte.materiais.storage_path, numero: atual.numero_original }
  }
  return null
})
const opcao = ref('')
const tentativa = ref('')
const resultado = ref<Resultado>()
const conquistas = ref<{ codigo: string, nome: string }[]>([])
const avisoMeta = ref(false)
const subiuNivel = ref(false)
const ocupada = ref(false)
const falha = ref('')
const limite = ref(false)
const contestando = ref(false)
const contestada = ref(false)
const motivo = ref('')
const avancando = ref(false)
const erroProxima = ref(false)

async function avancar() {
  if (!$supabase || !prova.value || avancando.value) return
  avancando.value = true
  erroProxima.value = false
  try {
    const { data, error } = await $supabase.rpc('proximas_questoes', {
      p_prova: prova.value,
      p_modo: modo.value === 'refazer' ? 'treino' : modo.value === 'prova_real' ? 'prova_real' : 'novas',
      p_assunto: typeof rota.query.assunto === 'string' ? rota.query.assunto || null : null,
      p_n: modo.value === 'refazer' ? 2 : 1,
    }).select('id').returns<{ id: string }[]>()
    if (error || !Array.isArray(data)) {
      erroProxima.value = true
      return
    }
    const proxima = data.find(item => item.id !== id.value)
    await navigateTo(proxima ? { ...voltar.value, path: `/questoes/${proxima.id}` } : voltar.value)
  }
  finally { avancando.value = false }
}

async function responder() {
  if (!$supabase || !opcao.value || ocupada.value || resultado.value || limite.value || contestada.value) return
  ocupada.value = true
  falha.value = ''
  tentativa.value ||= crypto.randomUUID()
  const diaAnterior = estado.value?.dia
  try {
    const { data, error } = await $supabase.rpc('registrar_resposta', {
      p_questao: id.value, p_alternativa: opcao.value, p_id_cliente: tentativa.value, p_modo: modo.value,
    }).single<Resultado>()
    if (error) {
      limite.value = error.code === 'DL001'
      if (limite.value) await carregar()
      else falha.value = error.code === '42501' ? 'Seu acesso não permite registrar a resposta.' : 'Não foi possível confirmar a resposta. Você pode tentar reenviar.'
      return
    }
    resultado.value = data
    avisoMeta.value = data.meta_cumprida_hoje && (diaAnterior?.respondidas_hoje ?? 0) < (diaAnterior?.meta ?? 0)
    subiuNivel.value = data.nivel > (diaAnterior?.nivel ?? data.nivel)
    if (data.conquistas.length) {
      const catalogo = await $supabase.from('conquistas').select('codigo,nome').in('codigo', data.conquistas)
      const nomes = new Map<string, string>(catalogo.data?.map(item => [item.codigo, item.nome]))
      conquistas.value = data.conquistas.map(codigo => ({
        codigo,
        nome: titulosConquistas.get(codigo) ?? nomes.get(codigo) ?? codigo,
      }))
    }
    await carregar()
  }
  finally { ocupada.value = false }
}

async function contestar() {
  if (!$supabase || ocupada.value || contestada.value) return
  ocupada.value = true
  falha.value = ''
  try {
    const { error } = await $supabase.rpc('contestar_questao', { p_questao: id.value, p_motivo: motivo.value.trim() || null })
    if (error) {
      falha.value = error.code === '42501' ? 'Seu acesso não permite contestar a questão.' : 'Não foi possível contestar. Tente novamente.'
      return
    }
    contestada.value = true
    contestando.value = false
    await carregar()
  }
  finally { ocupada.value = false }
}
</script>

<template>
  <PaginaEstudo titulo="Questão">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar este conteúdo.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!questao" titulo="Questão não encontrada.">
      <Button as-child variant="outline" class="min-h-11">
        <NuxtLink :to="voltar">Voltar para questões</NuxtLink>
      </Button>
    </EstadoVazio>
    <Card v-else class="gap-4 rounded-xl p-5">
      <PaginaCadernoOficial v-if="paginaOficial" :key="id" v-bind="paginaOficial" />
      <form class="space-y-4" @submit.prevent="responder">
        <fieldset :disabled="!!tentativa || ocupada || contestada || contestando" class="grid min-w-0 gap-2">
          <legend class="mb-3 wrap-anywhere font-medium whitespace-pre-wrap">{{ questao.enunciado }}</legend>
          <label
            v-for="alternativa in questao.alternativas" :key="alternativa.letra" class="flex min-h-11 items-center gap-3 rounded-md border p-2"
            :class="{
              'resposta-certa': alternativa.letra === resultado?.gabarito,
              'resposta-errada': resultado && !resultado.correta && alternativa.letra === opcao,
            }"
          >
            <input v-model="opcao" type="radio" name="alternativa" :value="alternativa.letra" class="size-4 shrink-0 accent-primary">
            <span class="wrap-anywhere">{{ alternativa.letra }}. {{ alternativa.texto }}</span>
            <CircleCheck v-if="alternativa.letra === resultado?.gabarito" class="ml-auto size-5 shrink-0" aria-label="Alternativa correta" />
            <CircleX v-else-if="resultado && !resultado.correta && alternativa.letra === opcao" class="ml-auto size-5 shrink-0" aria-label="Alternativa incorreta" />
          </label>
        </fieldset>
        <Button v-if="!resultado && !limite && !contestada && !contestando" type="submit" class="min-h-11" :disabled="!opcao || ocupada">
          {{ ocupada ? 'Confirmando…' : tentativa ? 'Reenviar resposta' : 'Confirmar resposta' }}
        </Button>
      </form>
      <p v-if="falha" role="alert" class="text-destructive">{{ falha }}</p>
      <div v-if="limite" role="status" class="space-y-2">
        <p>Você fez as {{ estado?.dia.limite_novas }} questões novas de hoje. Faça o Treino ou volte amanhã.</p>
        <Button v-if="estado?.dia.treino_pendentes" as-child variant="outline" class="min-h-11"><NuxtLink to="/questoes?modo=treino">Abrir Treino</NuxtLink></Button>
      </div>
      <div v-if="resultado" role="status" class="space-y-2 rounded-lg bg-accent p-3 text-accent-foreground">
        <p
          class="flex items-center gap-2 rounded-md border p-2 font-semibold"
          :class="resultado.correta ? 'resposta-certa' : 'resposta-errada'"
        >
          <component :is="resultado.correta ? CircleCheck : CircleX" class="size-5 shrink-0" aria-hidden="true" />
          <span>{{ resultado.correta ? 'Resposta certa!' : 'Resposta errada.' }} Gabarito: {{ resultado.gabarito }}</span>
        </p>
        <p v-if="resultado.xp_ganho">+{{ resultado.xp_ganho }} XP</p>
        <p v-if="avisoMeta" class="flex items-center gap-2"><FogoSequencia :aceso="true" :animar="true" /> Meta do dia cumprida!</p>
        <p v-if="subiuNivel">Subiu para o nível {{ resultado.nivel }}.</p>
        <p>Sequência: {{ resultado.sequencia }} {{ resultado.sequencia === 1 ? 'dia' : 'dias' }}</p>
        <p v-for="conquista in conquistas" :key="conquista.codigo" class="flex items-center gap-2">
          <img
            v-if="titulosConquistas.has(conquista.codigo)"
            :src="`/conquistas/${conquista.codigo}.png`"
            alt=""
            width="40"
            height="40"
            class="size-10 shrink-0 [image-rendering:pixelated]"
          >
          <span>Nova conquista: {{ conquista.nome }}</span>
        </p>
        <p v-if="questao.justificativa" class="whitespace-pre-wrap">{{ questao.justificativa }}</p>
      </div>
      <section v-if="resultado" class="space-y-2">
        <h2 class="font-semibold">Referências</h2>
        <p v-if="!questao.questao_citacoes.length" class="text-sm text-muted-foreground">Nenhuma citação disponível.</p>
        <div v-for="fonte in questao.questao_citacoes" :key="fonte.id" class="space-y-2 rounded-lg border p-3">
          <p>{{ fonte.materiais?.titulo ?? 'Material de referência' }}<span v-if="fonte.pagina"> · Página {{ fonte.pagina }}</span></p>
          <blockquote class="wrap-anywhere border-l-2 pl-2">{{ fonte.citacao }}</blockquote>
          <NuxtLink v-if="fonte.material_id" class="inline-flex min-h-11 items-center underline" :to="{ path: `/materiais/${fonte.material_id}`, query: { pagina: fonte.pagina } }">Abrir material</NuxtLink>
        </div>
      </section>
      <p v-if="contestada" role="status">Questão contestada e retirada do estoque.</p>
      <form v-else-if="contestando" class="grid gap-2" @submit.prevent="contestar">
        <p>A contestação retira esta questão do estoque definitivamente.</p>
        <label class="grid gap-1">Motivo (opcional)<textarea v-model="motivo" maxlength="2000" class="rounded-md border bg-background p-2" /></label>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" variant="destructive" class="min-h-11" :disabled="ocupada">Confirmar contestação</Button>
          <Button type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="contestando = false">Cancelar</Button>
        </div>
      </form>
      <p v-if="erroProxima" role="alert" class="text-sm text-destructive">Não foi possível buscar a próxima questão. Tente novamente.</p>
      <div class="flex flex-wrap gap-2">
        <Button v-if="(resultado || contestada) && !contestando" type="button" class="min-h-11" :disabled="ocupada || avancando" @click="avancar">
          {{ avancando ? 'Buscando questão…' : 'Próxima questão' }}
        </Button>
        <Button as-child variant="outline" class="min-h-11"><NuxtLink :to="voltar">{{ resultado || contestada ? 'Voltar para a fila' : 'Voltar para questões' }}</NuxtLink></Button>
        <Button v-if="!contestando && !contestada && !limite && (!tentativa || resultado)" type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="contestando = true">Contestar questão</Button>
      </div>
    </Card>
  </PaginaEstudo>
</template>
