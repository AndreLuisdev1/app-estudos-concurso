<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'

const props = defineProps<{ recurso: 'materiais' | 'questoes' }>()
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const rota = useRoute()
const id = computed(() => String(rota.params.id))
const prova = computed(() => estado.value?.onboarding.prova_id)
const titulo = computed(() => props.recurso === 'materiais' ? 'Material' : 'Questão')
const { data: texto, status, error, refresh } = useAsyncData(
  computed(() => `detalhe:${perfil.value?.id}:${prova.value}:${props.recurso}:${id.value}`),
  async () => {
    if (!$supabase || !prova.value || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.value)) return ''

    if (props.recurso === 'materiais') {
      const { data, error } = await $supabase.from('materiais')
        .select('titulo').eq('prova_id', prova.value).eq('id', id.value).maybeSingle()
      if (error) throw error
      return data?.titulo ?? ''
    }
    const { data, error } = await $supabase.from('questoes')
      .select('enunciado').eq('prova_id', prova.value).eq('id', id.value).eq('status', 'aprovada').maybeSingle()
    if (error) throw error
    return data?.enunciado ?? ''
  },
)
</script>

<template>
  <PaginaEstudo :titulo="titulo">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar este conteúdo.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!texto" :titulo="recurso === 'materiais' ? 'Material não encontrado.' : 'Questão não encontrada.'">
      <Button as-child variant="outline" class="min-h-11">
        <NuxtLink :to="`/${recurso}`">Voltar para {{ recurso === 'materiais' ? 'materiais' : 'questões' }}</NuxtLink>
      </Button>
    </EstadoVazio>
    <Card v-else class="rounded-xl p-5">
      <p class="leading-relaxed">{{ texto }}</p>
    </Card>
  </PaginaEstudo>
</template>
