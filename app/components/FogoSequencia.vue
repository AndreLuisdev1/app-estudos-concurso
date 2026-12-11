<script setup lang="ts">
import { Flame } from '@lucide/vue'

defineProps<{ aceso: boolean, animar?: boolean }>()
</script>

<template>
  <Flame
    aria-hidden="true"
    class="size-5 shrink-0"
    :class="[aceso ? 'fill-orange-300 text-orange-800 dark:fill-orange-500 dark:text-orange-200' : 'text-muted-foreground',
             aceso && animar && 'fogo-celebracao']"
  />
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .fogo-celebracao {
    transform-origin: center bottom;
    animation: acender 650ms ease-out;
  }
}

@keyframes acender {
  0%, 100% { transform: scale(1); }
  45% { transform: scale(1.3) rotate(-8deg); }
  70% { transform: scale(1.15) rotate(5deg); }
}
</style>
