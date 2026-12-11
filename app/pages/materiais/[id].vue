<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { ErroMaterial } from '~/composables/useMateriais'
import { estadosMaterial, espacamentoMaterial, tiposMaterial } from '~/lib/material'

useHead({ title: 'Material · Estudos da Julia' })
const rota = useRoute()
const paginaCitacao = computed(() => typeof rota.query.pagina === 'string' && /^[1-9]\d{0,9}$/.test(rota.query.pagina) && Number(rota.query.pagina) <= 2147483647
  ? Number(rota.query.pagina) : null)
const { $supabase } = useNuxtApp()
const { estado, carregar } = useEstadoApp()
const { perfil } = useAcesso()
const operacoes = useMateriais()
const id = computed(() => String(rota.params.id))
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: resultado, status, error, refresh } = useAsyncData(
  computed(() => `material:${perfil.value?.id}:${prova.value}:${id.value}`),
  async () => {
    if (!prova.value || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.value)) {
      return { material: null, pdf: null, erroPdf: false }
    }
    const material = await operacoes.ler(prova.value, id.value)
    if (!material?.storage_path) return { material, pdf: null, erroPdf: false }
    try {
      return { material, pdf: await operacoes.linkPdf(material.storage_path), erroPdf: false }
    }
    catch {
      return { material, pdf: null, erroPdf: true }
    }
  },
)
const { data: pagina, status: estadoPagina, error: erroPagina } = useAsyncData(
  computed(() => `material:pagina:${perfil.value?.id}:${resultado.value?.material?.id}:${paginaCitacao.value}`),
  async () => {
    const material = resultado.value?.material
    if (!$supabase || !material || !paginaCitacao.value) return null
    const { data, error } = await $supabase.from('paginas_material').select('texto')
      .eq('material_id', material.id).eq('pagina', paginaCitacao.value).maybeSingle()
    if (error) throw error
    return data
  },
)
const enviandoReprocessamento = ref(false)
const extracao = shallowRef<AbortController | null>(null)
const progresso = ref<{ salvas: number, total: number } | null>(null)
const erroAcao = ref('')
const mensagem = ref('')
const podeExtrair = computed(() => {
  const material = resultado.value?.material
  return material?.storage_path && ['enviado', 'extraindo'].includes(material.status)
})
const estadoIngestao = computed(() => {
  const material = resultado.value?.material
  if (!material) return ''
  if (extracao.value || (material.status === 'enviado' && progresso.value?.salvas)) return estadosMaterial.extraindo
  if (material.status === 'enviado' && !material.storage_path) return 'Envio pendente'
  return estadosMaterial[material.status]
})

watch([id, prova], () => {
  extracao.value?.abort()
  extracao.value = null
  progresso.value = null
  erroAcao.value = ''
  mensagem.value = ''
})
onScopeDispose(() => extracao.value?.abort())

async function extrair() {
  const material = resultado.value?.material
  if (!material || !podeExtrair.value || extracao.value) return
  const controle = new AbortController()
  extracao.value = controle
  erroAcao.value = ''
  mensagem.value = ''
  try {
    await operacoes.extrair(material, (salvas, total) => {
      if (!controle.signal.aborted) progresso.value = { salvas, total }
    }, controle.signal)
    if (controle.signal.aborted) return
    mensagem.value = 'Extração concluída.'
    await refresh()
  }
  catch (falha) {
    if (!controle.signal.aborted) {
      erroAcao.value = falha instanceof ErroMaterial ? falha.message : 'Não foi possível extrair as páginas. Tente novamente.'
    }
  }
  finally {
    if (extracao.value === controle) extracao.value = null
  }
}

async function reprocessar() {
  const material = resultado.value?.material
  if (!material?.storage_path || enviandoReprocessamento.value) return
  enviandoReprocessamento.value = true
  erroAcao.value = ''
  mensagem.value = ''
  try {
    await operacoes.reprocessar(material)
    mensagem.value = 'Material marcado para reprocessamento.'
    await Promise.all([refresh(), carregar()])
  }
  catch (falha) {
    erroAcao.value = falha instanceof ErroMaterial ? falha.message : 'Não foi possível solicitar o reprocessamento.'
  }
  finally {
    enviandoReprocessamento.value = false
  }
}
</script>

<template>
  <PaginaEstudo titulo="Material">
    <EstadoVazio v-if="status === 'pending' && !resultado?.material" titulo="Carregando material…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar este material.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!resultado?.material" titulo="Material não encontrado.">
      <Button as-child variant="outline" class="min-h-11"><NuxtLink to="/materiais">Voltar para materiais</NuxtLink></Button>
    </EstadoVazio>
    <Card v-else class="gap-5 rounded-2xl p-5 sm:p-7">
      <div class="space-y-2">
        <p class="text-sm text-muted-foreground">{{ tiposMaterial[resultado.material.tipo] }}</p>
        <h2 class="wrap-anywhere text-xl font-semibold">{{ resultado.material.titulo }}</h2>
        <p v-if="resultado.material.descricao" class="wrap-anywhere text-sm">{{ resultado.material.descricao }}</p>
      </div>
      <dl class="grid gap-3 border-y py-4 text-sm sm:grid-cols-2">
        <div v-if="resultado.material.autores"><dt class="text-muted-foreground">Autores</dt><dd>{{ resultado.material.autores }}</dd></div>
        <div v-if="resultado.material.ano"><dt class="text-muted-foreground">Ano</dt><dd>{{ resultado.material.ano }}</dd></div>
        <div v-if="resultado.material.banca"><dt class="text-muted-foreground">Banca</dt><dd>{{ resultado.material.banca }}</dd></div>
        <div v-if="resultado.material.total_paginas !== null"><dt class="text-muted-foreground">Páginas</dt><dd>{{ resultado.material.total_paginas }}</dd></div>
        <div>
          <dt class="text-muted-foreground">Ingestão</dt>
          <dd>{{ estadoIngestao }}</dd>
        </div>
      </dl>
      <p v-if="resultado.material.status === 'erro'" class="text-sm text-destructive">
        {{ resultado.material.erro || 'O processamento do PDF foi interrompido.' }}
      </p>
      <div v-if="progresso" class="space-y-1">
        <p role="status" class="text-sm text-muted-foreground">{{ progresso.salvas }} de {{ progresso.total }} páginas salvas</p>
        <progress aria-label="Páginas da extração salvas" :max="progresso.total" :value="progresso.salvas" class="block h-2 w-full accent-primary" />
      </div>
      <p v-else-if="extracao" role="status" class="text-sm text-muted-foreground">Preparando a extração…</p>
      <p v-if="erroAcao" role="alert" class="text-sm text-destructive">{{ erroAcao }}</p>
      <p v-if="mensagem" role="status" class="text-sm text-muted-foreground">{{ mensagem }}</p>
      <section v-if="paginaCitacao" class="space-y-2 rounded-lg border p-3">
        <h3 class="font-semibold">Página {{ paginaCitacao }}</h3>
        <p v-if="estadoPagina === 'pending'" role="status">Carregando o texto da página…</p>
        <p v-else-if="erroPagina" role="status">Não foi possível carregar o texto desta página.</p>
        <p v-else-if="!pagina?.texto" class="text-muted-foreground">O texto desta página não está disponível.</p>
        <p v-else class="wrap-anywhere whitespace-pre-wrap">{{ espacamentoMaterial(pagina.texto) }}</p>
      </section>
      <div class="flex flex-wrap gap-2">
        <Button v-if="podeExtrair" class="min-h-11" :disabled="!!extracao" @click="extrair">
          {{ extracao ? 'Extraindo…' : resultado.material.status === 'extraindo' || progresso ? 'Retomar extração' : 'Extrair páginas' }}
        </Button>
        <Button v-if="resultado.pdf" as-child :variant="podeExtrair ? 'outline' : 'default'" class="min-h-11">
          <a :href="paginaCitacao ? `${resultado.pdf}#page=${paginaCitacao}` : resultado.pdf" target="_blank" rel="noopener noreferrer">Abrir PDF original</a>
        </Button>
        <Button v-if="resultado.erroPdf" variant="outline" class="min-h-11" @click="refresh()">Tentar abrir o PDF novamente</Button>
        <Button v-if="resultado.material.status === 'erro' && resultado.material.storage_path" variant="outline" class="min-h-11" :disabled="enviandoReprocessamento" @click="reprocessar">
          Reprocessar
        </Button>
        <Button as-child variant="ghost" class="min-h-11"><NuxtLink to="/materiais">Voltar para materiais</NuxtLink></Button>
      </div>
    </Card>
  </PaginaEstudo>
</template>
