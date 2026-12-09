<script setup lang="ts">
withDefaults(defineProps<{ titulo: string, mostrarSemProva?: boolean }>(), { mostrarSemProva: false })
const { estado } = useEstadoApp()
</script>

<template>
  <section class="space-y-6">
    <div class="space-y-1">
      <h1 class="text-3xl leading-tight font-semibold tracking-tight text-foreground sm:text-4xl">{{ titulo }}</h1>
      <p v-if="estado?.onboarding.nome" class="text-sm text-muted-foreground">{{ estado.onboarding.nome }}</p>
    </div>
    <slot name="topo" />
    <EstadoVazio
      v-if="estado?.onboarding.tem_prova === false"
      titulo="Ainda não há prova configurada."
      frase="O André está preparando o conteúdo."
    />
    <slot v-if="estado?.onboarding.tem_prova || mostrarSemProva" />
  </section>
</template>
