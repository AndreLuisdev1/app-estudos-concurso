<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import type { EventoOffline } from '~/lib/fila-offline'
import type { QuestaoOffline } from '~/utils/banco-offline'

definePageMeta({ layout: false })
useHead({ title: 'Estudo offline · Estudos da Julia' })

const { online, conta, dados, carregando, baixando, sincronizando, aviso, enfileirar, sincronizar } = useEstudoOffline()
const { estado } = useEstadoApp()
const questao = computed(() => dados.value?.questoes[0])
const opcao = ref('')
const motivo = ref('')
const contestando = ref(false)
const salvando = ref(false)
const correcao = shallowRef<{ questao: QuestaoOffline, correta: boolean }>()
const confirmacao = ref('')

watch(() => questao.value?.id, () => {
  opcao.value = ''
  motivo.value = ''
  contestando.value = false
})
watch(conta, () => {
  correcao.value = undefined
  confirmacao.value = ''
})

async function salvar(tipo: EventoOffline['tipo']) {
  const atual = questao.value
  if (!atual || salvando.value || (tipo === 'resposta' && !opcao.value)) return
  const base = { questao: atual.id, id: crypto.randomUUID(), quando: new Date().toISOString() }
  const evento: EventoOffline = tipo === 'resposta'
    ? { ...base, tipo, alternativa: opcao.value, modo: atual.modo }
    : { ...base, tipo, motivo: motivo.value.trim() || null }
  salvando.value = true
  try {
    if (!await enfileirar(evento)) return
    if (evento.tipo === 'resposta') {
      correcao.value = { questao: atual, correta: evento.alternativa === atual.gabarito }
      confirmacao.value = ''
    }
    else {
      confirmacao.value = 'Contestação salva. Ela será enviada quando houver conexão.'
    }
  }
  finally { salvando.value = false }
}
</script>

<template>
  <main class="mx-auto grid w-full max-w-2xl gap-4 px-4 pt-[max(--spacing(6),env(safe-area-inset-top))] pb-[max(--spacing(6),env(safe-area-inset-bottom))] sm:px-6">
    <header class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-2xl font-semibold">Estudo offline</h1>
      <Button v-if="online" as-child variant="outline" class="min-h-11">
        <NuxtLink :to="conta ? '/questoes' : '/login'">{{ conta ? 'Voltar para questões' : 'Entrar na conta' }}</NuxtLink>
      </Button>
    </header>
    <p role="status" class="text-sm text-muted-foreground">
      {{ online ? 'Com conexão.' : 'Sem conexão. As respostas ficam salvas neste dispositivo.' }}
    </p>

    <Card v-if="dados?.dia" class="gap-2 rounded-2xl p-4">
      <h2 class="font-semibold">Meta de hoje</h2>
      <p>{{ dados.dia.respondidas_hoje }} de {{ dados.dia.meta }} respostas · {{ dados.dia.xp_total }} XP</p>
      <p class="text-sm text-muted-foreground">{{ online ? 'Último estado salvo.' : 'Último estado salvo · Atualiza ao voltar a conexão.' }}</p>
    </Card>

    <div v-if="conta" class="grid gap-2" role="status">
      <p v-if="sincronizando">Sincronizando questões…</p>
      <p v-if="dados?.fila.length">Pendências para enviar: {{ dados.fila.length }}</p>
      <p v-if="dados?.descartadas" class="rounded-lg bg-accent px-3 py-2 text-accent-foreground">
        Respostas descartadas porque o teto de questões novas foi atingido: {{ dados.descartadas }}.
      </p>
      <p v-if="aviso">{{ aviso }}</p>
    </div>
    <Button v-if="online && dados?.fila.length && !sincronizando" variant="outline" class="min-h-11 justify-self-start" @click="sincronizar">
      Sincronizar agora
    </Button>

    <EstadoVazio v-if="carregando || baixando" titulo="Carregando pacote…" />
    <EstadoVazio v-else-if="!conta" titulo="Entre na sua conta com conexão para estudar offline." />
    <EstadoVazio
      v-else-if="online && estado?.onboarding.tem_prova === false"
      titulo="Ainda não há prova configurada."
      frase="O André está preparando o conteúdo."
    />
    <Card v-else-if="correcao" class="gap-3 rounded-2xl p-4">
      <div aria-live="polite" class="grid gap-2">
        <h2 class="rounded-md border p-2 font-semibold" :class="correcao.correta ? 'resposta-certa' : 'resposta-errada'">
          {{ correcao.correta ? 'Resposta correta' : 'Resposta incorreta' }}
        </h2>
        <p>Gabarito: {{ correcao.questao.gabarito }}</p>
        <p class="whitespace-pre-wrap">{{ correcao.questao.justificativa }}</p>
        <ul v-if="correcao.questao.citacoes.length" class="grid gap-2 text-sm">
          <li v-for="(fonte, indice) in correcao.questao.citacoes" :key="indice">
            {{ fonte.material }}{{ fonte.pagina ? `, página ${fonte.pagina}` : '' }} · {{ fonte.citacao }}
          </li>
        </ul>
        <p class="text-sm text-muted-foreground">Correção do pacote salvo. O servidor confirma o XP ao sincronizar.</p>
      </div>
      <Button class="min-h-11 justify-self-start" @click="correcao = undefined">{{ questao ? 'Próxima questão' : 'Concluir pacote' }}</Button>
    </Card>
    <Card v-else-if="questao" class="gap-4 rounded-2xl p-4">
      <p class="text-sm text-muted-foreground">Questões no pacote: {{ dados?.questoes.length }}</p>
      <p v-if="confirmacao" role="status">{{ confirmacao }}</p>
      <PaginaCadernoOficial v-if="questao.caderno" :key="questao.id" v-bind="questao.caderno" />
      <h2 class="whitespace-pre-wrap font-semibold">{{ questao.enunciado }}</h2>
      <form v-if="!contestando" class="grid gap-3" @submit.prevent="salvar('resposta')">
        <fieldset class="grid min-w-0 gap-2">
          <legend class="mb-2 text-sm">Escolha uma alternativa</legend>
          <label v-for="alternativa in questao.alternativas" :key="alternativa.letra" class="flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2">
            <input v-model="opcao" type="radio" name="alternativa-offline" :value="alternativa.letra" class="size-4 shrink-0 accent-primary">
            <span>{{ alternativa.letra }}. {{ alternativa.texto }}</span>
          </label>
        </fieldset>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" class="min-h-11" :disabled="!opcao || salvando">Responder</Button>
          <Button type="button" variant="outline" class="min-h-11" @click="contestando = true">Contestar questão</Button>
        </div>
      </form>
      <form v-else class="grid gap-3" @submit.prevent="salvar('contestacao')">
        <label class="grid gap-2">
          Motivo da contestação (opcional)
          <textarea v-model="motivo" maxlength="2000" rows="3" class="rounded-lg border bg-background p-2" />
        </label>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" class="min-h-11" :disabled="salvando">Confirmar contestação</Button>
          <Button type="button" variant="outline" class="min-h-11" @click="contestando = false">Cancelar</Button>
        </div>
      </form>
    </Card>
    <EstadoVazio v-else titulo="Nenhuma questão salva para estudar offline." frase="Com conexão, abra Questões para baixar um pacote.">
      <p v-if="confirmacao" role="status">{{ confirmacao }}</p>
    </EstadoVazio>
  </main>
</template>
