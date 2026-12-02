<script setup lang="ts">
import { BookOpen } from '@lucide/vue'
import { Card } from '~/components/ui/card'

withDefaults(defineProps<{ titulo: string, frase?: string }>(), { frase: undefined })
</script>

<template>
  <Card class="items-start gap-5 rounded-2xl p-6 sm:p-8">
    <div class="grid size-11 place-items-center rounded-xl bg-accent text-accent-foreground">
      <BookOpen aria-hidden="true" class="size-5" />
    </div>
    <div role="status" class="space-y-2">
      <h2 class="text-lg leading-tight font-semibold">{{ titulo }}</h2>
      <p v-if="frase" class="max-w-prose text-sm leading-relaxed text-muted-foreground">{{ frase }}</p>
    </div>
    <slot />
  </Card>
</template>
