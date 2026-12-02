<script setup lang="ts">
import { Lock, Trophy } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'

useHead({ title: 'Conquistas · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { data: conquistas, status, error, refresh } = useAsyncData(
  computed(() => `conquistas:${perfil.value?.id}`),
  async () => {
    if (!$supabase || !perfil.value) return []
    const [catalogo, obtidas] = await Promise.all([
      $supabase.from('conquistas').select('codigo,nome,descricao').order('ordem'),
      $supabase.from('conquistas_usuario').select('codigo').eq('usuario_id', perfil.value.id),
    ])
    if (catalogo.error) throw catalogo.error
    if (obtidas.error) throw obtidas.error
    const codigos = new Set(obtidas.data.map(item => item.codigo))
    return catalogo.data.map(item => ({ ...item, obtida: codigos.has(item.codigo) }))
  },
)
</script>

<template>
  <PaginaEstudo titulo="Conquistas" mostrar-sem-prova>
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando conquistas…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar suas conquistas.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <ul v-else class="grid gap-3 sm:grid-cols-2">
      <li v-for="item in conquistas" :key="item.codigo">
        <Card class="h-full gap-2 rounded-xl p-5" :class="{ 'text-muted-foreground': !item.obtida }">
          <component :is="item.obtida ? Trophy : Lock" class="size-5" :aria-label="item.obtida ? 'Conquista obtida' : 'Conquista bloqueada'" role="img" />
          <h2 class="font-semibold">{{ item.nome }}</h2>
          <p class="text-sm">{{ item.descricao }}</p>
        </Card>
      </li>
    </ul>
  </PaginaEstudo>
</template>
