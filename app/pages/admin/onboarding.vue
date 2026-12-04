<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import type { AssuntoEdital } from '~/lib/edital'
import type { DadosProva } from '~/types/prova'

useHead({ title: 'Configurar prova · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { estado, carregar } = useEstadoApp()
const { perfil } = useAcesso()
const { data: rascunho, status, error: erroLeitura, refresh } = useAsyncData(
  computed(() => 'rascunho-prova:' + perfil.value?.id),
  async () => {
    if (!$supabase || perfil.value?.papel !== 'admin') return { id: '', nome: '' }
    const resultado = await $supabase.from('provas').select('id,nome')
      .eq('ativa', false).order('criado_em', { ascending: false }).limit(1).maybeSingle<{ id: string, nome: string }>()
    if (resultado.error) throw resultado.error
    return resultado.data ?? { id: '', nome: '' }
  },
)
const selecao = ref<'prova' | 'edital' | null>(null)
const nova = ref(false)
const ocupada = ref(false)
const erro = ref('')
const sugestao = ref<AssuntoEdital[]>([])
let idSolicitado: string | undefined

const outrosPassos: Record<string, string> = {
  enviar_materiais: 'Enviar materiais',
  corrigir_materiais: 'Corrigir os materiais',
  aguardar_ingestao: 'Aguardar o processamento dos materiais',
  aguardar_precarga: 'Preparar o estoque inicial',
  pronto: 'A prova está pronta para estudo',
}
const passo = computed(() => estado.value?.onboarding.proximo_passo ?? 'criar_prova')
const prova = computed(() => estado.value?.onboarding.prova_id)
const prepararEstoque = computed(() => passo.value === 'aguardar_precarga' || passo.value === 'pronto')
const painel = computed(() => selecao.value ?? (
  passo.value === 'criar_prova' ? 'prova' : passo.value === 'importar_edital' ? 'edital' : 'materiais'
))

async function cadastrar(dados: DadosProva, assuntos: AssuntoEdital[]) {
  if (!$supabase || ocupada.value) return

  ocupada.value = true
  erro.value = ''
  idSolicitado ??= crypto.randomUUID()
  const campos = { ...dados, id: idSolicitado, ativa: false }
  try {
    const resposta = await $supabase.from('provas').insert(campos).select('id,nome').single<{ id: string, nome: string }>()
    if (resposta.error) {
      if (resposta.error.code === '23505') {
        await refresh()
        if (rascunho.value?.id === idSolicitado) {
          sugestao.value = assuntos
          return
        }
      }
      erro.value = resposta.error.code === '42501' ? 'Somente o administrador pode criar uma prova.' : 'Não foi possível criar a prova. Confira os dados e tente novamente.'
      return
    }
    rascunho.value = resposta.data
    sugestao.value = assuntos
  }
  finally {
    ocupada.value = false
  }
}

async function ativar() {
  if (!$supabase || !rascunho.value?.id || ocupada.value) return
  ocupada.value = true
  erro.value = ''
  try {
    const resposta = await $supabase.rpc('ativar_prova', { p_prova: rascunho.value.id })
    if (resposta.error) {
      erro.value = resposta.error.code === '42501' ? 'Somente o administrador pode ativar a prova.' : 'Não foi possível ativar a prova. Tente novamente.'
      return
    }
    idSolicitado = undefined
    nova.value = false
    selecao.value = null
    await Promise.all([carregar(), refresh()])
  }
  finally {
    ocupada.value = false
  }
}

async function avancar() {
  selecao.value = null
  sugestao.value = []
  await carregar()
}
</script>

<template>
  <section class="space-y-6">
    <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">Configurar prova</h1>
    <ol aria-label="Etapas da configuração" class="grid gap-2 sm:grid-cols-3">
      <li>
        <Button
          variant="outline" class="min-h-11 w-full justify-start whitespace-normal aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground sm:justify-center"
          :disabled="ocupada" :aria-current="painel === 'prova' ? 'step' : undefined"
          @click="selecao = 'prova'; erro = ''"
        >
          1. Prova<span v-if="prova" class="text-muted-foreground"> · Concluída</span>
        </Button>
      </li>
      <li>
        <Button
          variant="outline" class="min-h-11 w-full justify-start whitespace-normal aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground sm:justify-center"
          :disabled="!prova || ocupada" :aria-current="painel === 'edital' ? 'step' : undefined"
          @click="selecao = 'edital'; erro = ''"
        >
          2. Edital<span v-if="estado?.onboarding.folhas" class="text-muted-foreground"> · Concluída</span>
        </Button>
      </li>
      <li>
        <Button
          variant="outline" class="min-h-11 w-full justify-start whitespace-normal aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground sm:justify-center"
          :disabled="!estado?.onboarding.folhas || ocupada" :aria-current="painel === 'materiais' ? 'step' : undefined"
          @click="selecao = null; erro = ''"
        >
          3. Materiais
        </Button>
      </li>
    </ol>

    <template v-if="painel === 'prova'">
      <EstadoVazio v-if="status === 'pending'" titulo="Carregando o cadastro…" />
      <EstadoVazio v-else-if="erroLeitura" titulo="Não foi possível carregar o cadastro.">
        <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
      </EstadoVazio>
      <Card v-else-if="rascunho?.id" class="gap-4 rounded-2xl p-5 sm:p-7">
        <h2 class="text-xl font-semibold">Ativar a prova</h2>
        <p class="font-medium">{{ rascunho.nome }}</p>
        <p class="text-sm text-muted-foreground">Ao ativar, esta prova passa a ser a prova atual da estudante.</p>
        <Button class="min-h-11 self-start" :disabled="ocupada" @click="ativar">{{ ocupada ? 'Ativando…' : 'Ativar prova' }}</Button>
      </Card>
      <Card v-else-if="prova && !nova" class="gap-4 rounded-2xl p-5 sm:p-7">
        <h2 class="text-xl font-semibold">Prova ativa</h2>
        <p>{{ estado?.onboarding.nome }}</p>
        <Button variant="outline" class="min-h-11 self-start" @click="nova = true">Cadastrar outra prova</Button>
      </Card>
      <FormularioProva v-else :salvando="ocupada" @salvar="cadastrar" />
      <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>
    </template>

    <EditorEdital v-else-if="painel === 'edital' && prova" :key="prova" :prova="prova" :sugestao="sugestao" @salvo="avancar" />
    <EstadoVazio
      v-else
      :titulo="outrosPassos[passo] ?? 'Configuração da prova'"
      :frase="passo === 'enviar_materiais' ? 'Se tiver provas anteriores, envie primeiro duas com seus gabaritos.' : undefined"
    >
      <Button v-if="['enviar_materiais', 'aguardar_ingestao', 'corrigir_materiais'].includes(passo)" as-child variant="outline" class="min-h-11">
        <NuxtLink to="/materiais">Abrir materiais</NuxtLink>
      </Button>
      <Button v-else-if="prepararEstoque" as-child variant="outline" class="min-h-11">
        <NuxtLink :to="passo === 'aguardar_precarga' ? '/admin#importacao' : '/admin'">
          {{ passo === 'aguardar_precarga' ? 'Importar lotes e revisar questões' : 'Conferir o estoque no painel' }}
        </NuxtLink>
      </Button>
    </EstadoVazio>
  </section>
</template>
