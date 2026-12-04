<script setup lang="ts">
const rota = useRoute()
useHead({ title: 'Questão · Estudos da Julia' })
</script>

<template>
  <DetalheEstudo :key="String(rota.params.id)" />
</template>
