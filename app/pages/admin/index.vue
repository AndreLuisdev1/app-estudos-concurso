<script setup lang="ts">
import { Button } from '~/components/ui/button'

useHead({ title: 'Administração · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: lotes, status, error, refresh } = useAsyncData(
  computed(() => `lotes:${perfil.value?.id}:${prova.value}`),
  async () => {
    if (!$supabase || !prova.value || perfil.value?.papel !== 'admin') return 0
    const { count, error } = await $supabase.from('lotes_geracao')
      .select('id', { count: 'exact', head: true }).eq('prova_id', prova.value)
    if (error) throw error
    return count ?? 0
  },
)
</script>

<template>
  <PaginaEstudo titulo="Administração">
    <Button as-child variant="outline" class="min-h-11"><NuxtLink to="/admin/onboarding">Configurar prova</NuxtLink></Button>
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando lotes…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar os lotes.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!lotes" titulo="Nenhum lote ainda." frase="O cron só começa quando houver material pronto." />
    <p v-else role="status">Lotes de geração: {{ lotes }}</p>
  </PaginaEstudo>
</template>
