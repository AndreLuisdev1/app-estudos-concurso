<script setup lang="ts">
import { chaveContaOffline } from '~/utils/banco-offline'

const { online, ler, sincronizar } = useEstudoOffline()

async function atualizarOffline() {
  await ler()
  if (online.value) await sincronizar()
}

function aoMudarArmazenamento(evento: StorageEvent) {
  if (evento.key === chaveContaOffline || evento.key === null) void atualizarOffline()
}

onMounted(() => {
  void atualizarOffline()
  window.addEventListener('storage', aoMudarArmazenamento)
  window.addEventListener(chaveContaOffline, atualizarOffline)
})
onUnmounted(() => {
  window.removeEventListener('storage', aoMudarArmazenamento)
  window.removeEventListener(chaveContaOffline, atualizarOffline)
})
watch(online, atualizarOffline)
</script>

<template>
  <NuxtPwaManifest />
  <NuxtRouteAnnouncer />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
