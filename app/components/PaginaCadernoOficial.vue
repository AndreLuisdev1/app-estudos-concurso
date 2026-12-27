<script setup lang="ts">
import { comPdf, renderizarJpeg } from '~/utils/pdf'

const props = defineProps<{ caminho: string, pagina: number, numero: number }>()
const { linkPdf } = useMateriais()
const imagem = ref('')
const erro = ref(false)
const carregando = ref(true)
const cancelamento = new AbortController()
const { signal } = cancelamento

async function carregarPagina() {
  carregando.value = true
  erro.value = false
  try {
    const resposta = await fetch(await linkPdf(props.caminho), { signal })
    if (!resposta.ok) throw new Error('PDF indisponível')
    const imagemPagina = await comPdf(await resposta.arrayBuffer(), async (pdf) =>
      renderizarJpeg(await pdf.getPage(props.pagina), signal),
    )
    signal.throwIfAborted()
    imagem.value = URL.createObjectURL(imagemPagina)
  }
  catch {
    if (!signal.aborted) erro.value = true
  }
  finally {
    if (!signal.aborted) carregando.value = false
  }
}

onMounted(carregarPagina)
onBeforeUnmount(() => {
  cancelamento.abort()
  if (imagem.value) URL.revokeObjectURL(imagem.value)
})
</script>

<template>
  <figure class="min-w-0 space-y-2 rounded-lg border p-3">
    <figcaption class="text-sm font-medium">Questão {{ numero }} no caderno original · Página {{ pagina }}</figcaption>
    <p v-if="carregando" role="status" class="text-sm text-muted-foreground">Carregando a página do caderno…</p>
    <template v-else-if="erro">
      <p role="alert" class="text-sm text-destructive">Não foi possível carregar a página do caderno.</p>
      <button type="button" class="min-h-11 text-sm underline" @click="carregarPagina">Tentar novamente</button>
    </template>
    <a v-else :href="imagem" target="_blank" rel="noopener" class="block rounded-sm">
      <img :src="imagem" :alt="`Ampliar a página ${pagina} do caderno original, que contém a questão ${numero}`" class="block w-full rounded-sm">
    </a>
  </figure>
</template>
