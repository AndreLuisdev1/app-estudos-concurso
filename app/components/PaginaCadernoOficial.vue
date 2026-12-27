<script setup lang="ts">
import { baixarPdf, comPdf, renderizarJpeg } from '~/utils/pdf'

const props = defineProps<{ caminho?: string, imagemSalva?: Blob, pagina: number, numero: number }>()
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
    const imagemPagina = props.imagemSalva ?? (props.caminho
      ? await comPdf(await baixarPdf(await linkPdf(props.caminho), signal), async (pdf) =>
          renderizarJpeg(await pdf.getPage(props.pagina), signal),
        )
      : null)
    if (!imagemPagina) throw new Error('Página indisponível.')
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
