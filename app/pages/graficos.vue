<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'

useHead({ title: 'Gráficos · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: resumo, status, error, refresh } = useAsyncData(
  computed(() => `resumo:${perfil.value?.id}:${prova.value}`),
  async () => {
    if (!$supabase || !prova.value) return { respondidas: 0, acertos: 0 }
    const { data, error } = await $supabase.rpc('resumo_estudo', { p_prova: prova.value })
      .single<{ respondidas: number, acertos: number }>()
    if (error) throw error
    return data
  },
)
</script>

<template>
  <PaginaEstudo titulo="Gráficos">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando desempenho…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar seu desempenho.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <template v-else-if="!resumo?.respondidas">
      <EstadoVazio titulo="Responda algumas questões para ver seu desempenho." />
      <div aria-hidden="true" class="grid grid-cols-2 gap-3">
        <div v-for="n in 4" :key="n" class="h-23 rounded-xl border bg-muted" />
      </div>
    </template>
    <Card v-else class="rounded-xl p-5">
      <dl class="grid grid-cols-2 gap-3">
        <div><dt>Respondidas</dt><dd class="text-2xl font-semibold">{{ resumo.respondidas }}</dd></div>
        <div><dt>Acertos</dt><dd class="text-2xl font-semibold">{{ resumo.acertos }}</dd></div>
      </dl>
    </Card>
  </PaginaEstudo>
</template>
