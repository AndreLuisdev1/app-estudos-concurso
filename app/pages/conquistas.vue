<script setup lang="ts">
import { Lock, Trophy } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { dataConquista } from '~/lib/apresentacao-desempenho'
import { titulosConquistas } from '~/utils/avatares-conquistas'

useHead({ title: 'Conquistas · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { data: conquistas, status, error, refresh } = useAsyncData(
  computed(() => `conquistas:${perfil.value?.id}`),
  async () => {
    if (!$supabase || !perfil.value) return []
    const [catalogo, obtidas, fuso] = await Promise.all([
      $supabase.from('conquistas').select('codigo,nome,descricao').order('ordem'),
      $supabase.from('conquistas_usuario').select('codigo,obtida_em').eq('usuario_id', perfil.value.id),
      $supabase.rpc('fuso_estudo'),
    ])
    if (catalogo.error) throw catalogo.error
    if (obtidas.error) throw obtidas.error
    if (fuso.error) throw fuso.error
    const datas = new Map<string, string>(obtidas.data.map(item => [item.codigo, item.obtida_em]))
    return catalogo.data.map((item) => {
      const obtida_em = datas.get(item.codigo)
      return { ...item, obtida_em, data: obtida_em ? dataConquista(obtida_em, fuso.data as string) : null }
    })
  },
)
</script>

<template>
  <PaginaEstudo titulo="Conquistas" mostrar-sem-prova>
    <EstadoVazio v-if="status === 'pending'" titulo="Carregando conquistas…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar suas conquistas.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!conquistas?.length" titulo="Ainda não há conquistas no catálogo." />
    <ul v-else class="grid gap-3 sm:grid-cols-2">
      <li v-for="item in conquistas" :key="item.codigo">
        <Card class="h-full flex-row items-center gap-4 rounded-xl p-4" :class="item.obtida_em ? 'border-primary/40' : 'bg-muted text-muted-foreground'">
          <span v-if="titulosConquistas.has(item.codigo)" class="shrink-0">
            <img
              :src="`/conquistas/${item.codigo}.png`"
              alt=""
              width="80"
              height="80"
              class="size-20 [image-rendering:pixelated]"
              :class="{ grayscale: !item.obtida_em }"
            >
          </span>
          <div class="min-w-0 space-y-1">
            <h2 class="font-semibold text-foreground">{{ titulosConquistas.get(item.codigo) ?? item.nome }}</h2>
            <p class="text-sm">{{ item.descricao }}</p>
            <p class="flex flex-wrap items-center gap-2 text-sm font-medium">
              <component :is="item.obtida_em ? Trophy : Lock" aria-hidden="true" class="size-4 shrink-0" />
              <span v-if="item.obtida_em">Obtida em <time :datetime="item.obtida_em">{{ item.data }}</time></span>
              <span v-else>Bloqueada</span>
            </p>
          </div>
        </Card>
      </li>
    </ul>
  </PaginaEstudo>
</template>
