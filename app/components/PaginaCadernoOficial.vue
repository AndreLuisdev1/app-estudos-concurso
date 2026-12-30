<script setup lang="ts">
import { baixarPdf, comPdf, localizarNumerosDeQuestoes, renderizarJpeg, type PosicaoNoPdf } from '~/utils/pdf'

const props = defineProps<{ caminho?: string, imagemSalva?: Blob, posicaoSalva?: PosicaoNoPdf, pagina: number, numero: number }>()
const { linkPdf } = useMateriais()
const imagem = ref('')
const posicao = ref(props.posicaoSalva)
const erro = ref(false)
const carregando = ref(true)
const cancelamento = new AbortController()
const { signal } = cancelamento

async function carregarPagina() {
  carregando.value = true
  erro.value = false
  try {
    const imagemPagina = props.imagemSalva ?? (props.caminho
      ? await comPdf(await baixarPdf(await linkPdf(props.caminho), signal), async (pdf) => {
          const pagina = await pdf.getPage(props.pagina)
          const imagemOriginal = await renderizarJpeg(pagina, signal)
          posicao.value = (await localizarNumerosDeQuestoes(pagina)).get(props.numero)
          return imagemOriginal
        })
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
    <figcaption class="flex flex-wrap items-center gap-2 text-sm">
      <span class="rounded border border-red-600 bg-red-50 px-2 py-1 font-semibold text-red-900 dark:border-red-400 dark:bg-red-950 dark:text-red-100">Questão {{ numero }}</span>
      <span>Caderno original · Página {{ pagina }}</span>
    </figcaption>
    <p v-if="carregando" role="status" class="text-sm text-muted-foreground">Carregando a página do caderno…</p>
    <template v-else-if="erro">
      <p role="alert" class="text-sm text-destructive">Não foi possível carregar a página do caderno.</p>
      <button type="button" class="min-h-11 text-sm underline" @click="carregarPagina">Tentar novamente</button>
    </template>
    <a v-else :href="imagem" target="_blank" rel="noopener" class="relative block rounded-sm">
      <img :src="imagem" :alt="`Ampliar a página ${pagina} do caderno original, que contém a questão ${numero}`" class="block w-full rounded-sm">
      <span
        v-if="posicao"
        aria-hidden="true"
        data-testid="marcador-questao"
        class="pointer-events-none absolute h-3 w-2 -translate-x-full -translate-y-1/2 bg-red-700 [clip-path:polygon(0_0,100%_50%,0_100%)]"
        :style="{ left: `${posicao.x}%`, top: `${posicao.y}%` }"
      />
    </a>
  </figure>
</template>
