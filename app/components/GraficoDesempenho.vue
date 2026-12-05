<script setup lang="ts">
import { BarController, BarElement, CategoryScale, Chart, LinearScale, LineController, LineElement, PointElement, Tooltip } from 'chart.js'
import { taxaPercentual } from '~/lib/apresentacao-desempenho'

Chart.register(BarController, BarElement, CategoryScale, LinearScale, LineController, LineElement, PointElement, Tooltip)

const props = defineProps<{ tipo: 'bar' | 'line', rotulos: string[], valores: (number | null)[] }>()
const emit = defineEmits<{ selecionar: [indice: number] }>()
const tela = ref<HTMLCanvasElement>()
const escuro = useState<boolean>('tema-escuro')
let grafico: Chart<'bar' | 'line', (number | null)[], string> | undefined

function desenhar() {
  if (!tela.value) return
  grafico?.destroy()
  const cores = getComputedStyle(tela.value)
  const cor = cores.getPropertyValue('--primary').trim()
  const texto = cores.getPropertyValue('--muted-foreground').trim()
  const borda = cores.getPropertyValue('--border').trim()

  grafico = new Chart(tela.value, {
    type: props.tipo,
    data: { labels: props.rotulos, datasets: [{ data: props.valores, backgroundColor: cor, borderColor: cor, clip: false }] },
    options: {
      animation: false,
      maintainAspectRatio: false,
      scales: {
        x: { offset: true, ticks: { color: texto, maxRotation: 0, maxTicksLimit: 7 }, grid: { display: false } },
        y: { min: 0, max: 1, ticks: { color: texto, stepSize: 0.25, callback: valor => taxaPercentual(Number(valor)) }, grid: { color: borda } },
      },
      plugins: { tooltip: { callbacks: { label: item => taxaPercentual(item.parsed.y) } } },
      onClick: (_evento, pontos) => { if (pontos[0]) emit('selecionar', pontos[0].index) },
    },
  })
}

onMounted(desenhar)
watch([() => props.rotulos, () => props.valores, escuro], desenhar, { flush: 'post' })
onBeforeUnmount(() => grafico?.destroy())
</script>

<template>
  <div class="relative h-52 min-w-0 sm:h-64">
    <canvas ref="tela" aria-hidden="true" class="max-w-full" />
  </div>
</template>
