<script setup lang="ts">
import { Button } from '~/components/ui/button'

useHead({ title: 'Configurar prova · Estudos da Julia' })
const { estado } = useEstadoApp()
const textos: Record<string, string> = {
  criar_prova: 'Criar a prova',
  importar_edital: 'Importar o edital',
  enviar_materiais: 'Enviar materiais',
  corrigir_materiais: 'Corrigir os materiais',
  aguardar_ingestao: 'Aguardar o processamento dos materiais',
  aguardar_precarga: 'Aguardar a preparação das questões',
  pronto: 'A prova está pronta para estudo',
}
const passo = computed(() => estado.value?.onboarding.proximo_passo ?? 'criar_prova')
</script>

<template>
  <section class="space-y-6">
    <h1 class="text-3xl font-semibold tracking-tight sm:text-4xl">Configurar prova</h1>
    <EstadoVazio
      :titulo="textos[passo] ?? 'Configuração da prova'"
      :frase="passo === 'criar_prova' ? 'Cadastre uma prova para liberar os estudos.' : undefined"
    >
      <Button v-if="passo === 'enviar_materiais'" as-child variant="outline" class="min-h-11">
        <NuxtLink to="/materiais">Abrir materiais</NuxtLink>
      </Button>
    </EstadoVazio>
  </section>
</template>
