<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'

const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const rota = useRoute()
const id = computed(() => String(rota.params.id))
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: texto, status, error, refresh } = useAsyncData(
  computed(() => `detalhe:${perfil.value?.id}:${prova.value}:questoes:${id.value}`),
  async () => {
    if (!$supabase || !prova.value || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id.value)) return ''

    const { data, error } = await $supabase.from('questoes')
      .select('enunciado').eq('prova_id', prova.value).eq('id', id.value).eq('status', 'aprovada').maybeSingle()
    if (error) throw error
    return data?.enunciado ?? ''
  },
)
</script>

<template>
  <PaginaEstudo titulo="Questão">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar este conteúdo.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!texto" titulo="Questão não encontrada.">
      <Button as-child variant="outline" class="min-h-11">
        <NuxtLink to="/questoes">Voltar para questões</NuxtLink>
      </Button>
    </EstadoVazio>
    <Card v-else class="rounded-xl p-5">
      <p class="leading-relaxed">{{ texto }}</p>
    </Card>
  </PaginaEstudo>
</template>
