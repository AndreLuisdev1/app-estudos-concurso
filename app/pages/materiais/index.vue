<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'

useHead({ title: 'Materiais · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: materiais, status, error, refresh } = useAsyncData(
  computed(() => `materiais:${perfil.value?.id}:${prova.value}`),
  async () => {
    if (!$supabase || !prova.value) return []
    const { data, error } = await $supabase.from('materiais')
      .select('id,titulo').eq('prova_id', prova.value).order('titulo')
    if (error) throw error
    return data
  },
)
</script>

<template>
  <PaginaEstudo titulo="Materiais">
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando materiais…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar os materiais.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!materiais?.length" titulo="Nenhum material ainda." frase="Você pode usar livros, apostilas, editais e provas anteriores em PDF.">
      <Button disabled class="min-h-11" aria-describedby="envio-pdf">Adicionar o primeiro PDF</Button>
      <p id="envio-pdf" class="text-sm text-muted-foreground">O envio de PDFs ainda não está disponível.</p>
    </EstadoVazio>
    <ul v-else class="space-y-3">
      <li v-for="material in materiais" :key="material.id">
        <Card class="rounded-xl p-0">
          <NuxtLink :to="`/materiais/${material.id}`" class="min-h-11 rounded-xl px-4 py-3 font-medium hover:bg-muted">
            {{ material.titulo }}
          </NuxtLink>
        </Card>
      </li>
    </ul>
  </PaginaEstudo>
</template>
