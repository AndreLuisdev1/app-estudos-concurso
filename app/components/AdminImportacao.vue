<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Label } from '~/components/ui/label'

const props = defineProps<{ prova: string, disponivel: boolean, temLote: boolean }>()
const emit = defineEmits<{ importado: [] }>()
const { $supabase } = useNuxtApp()
const arquivo = shallowRef<File>()
const ocupado = ref(false)
const erro = ref('')
const itens = ref<{ item: number, status: string, questao_id?: string }[]>([])
const rotulos: Record<string, string> = {
  importada: 'Importada', existente: 'Já importada', duplicada: 'Questão duplicada', invalida: 'Questão inválida',
}

async function importar() {
  if (!$supabase || !arquivo.value || ocupado.value) return
  ocupado.value = true
  erro.value = ''
  itens.value = []
  try {
    let lote: unknown
    try {
      lote = JSON.parse((await arquivo.value.text()).replace(/^\uFEFF/, ''))
    }
    catch {
      erro.value = 'Escolha um arquivo JSON válido.'
      return
    }
    const resposta = await $supabase.rpc('importar_lote_questoes', { p_prova: props.prova, p_lote: lote })
    if (resposta.error) {
      erro.value = resposta.error.code === '42501' ? 'Somente o administrador pode importar um lote.'
        : resposta.error.code.startsWith('22') ? 'Confira a versão, o identificador e a lista de questões do lote.'
          : 'Não foi possível importar. Tente novamente com o mesmo arquivo.'
      return
    }
    itens.value = resposta.data
    emit('importado')
  }
  finally {
    ocupado.value = false
  }
}
</script>

<template>
  <Card id="importacao" class="gap-4 p-5">
    <h2 class="text-xl font-semibold">Importação privada</h2>
    <p v-if="!temLote" class="text-muted-foreground">Nenhum lote importado.</p>
    <form v-if="disponivel" class="grid max-w-lg gap-3" @submit.prevent="importar">
      <Label for="lote-questoes">Arquivo JSON do lote</Label>
      <div class="relative flex min-w-0 flex-wrap items-center gap-2">
        <input id="lote-questoes" type="file" accept=".json,application/json" class="peer sr-only" :disabled="ocupado" @change="arquivo = ($event.target as HTMLInputElement).files?.[0]">
        <label for="lote-questoes" aria-hidden="true" class="flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-sm font-medium peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-50">Escolher arquivo</label>
        <span class="min-w-0 wrap-anywhere text-sm text-muted-foreground">{{ arquivo?.name ?? 'Nenhum arquivo selecionado' }}</span>
      </div>
      <Button class="min-h-11 justify-self-start" type="submit" :disabled="!arquivo || ocupado">
        {{ ocupado ? 'Importando…' : 'Importar lote' }}
      </Button>
    </form>
    <p v-else class="text-sm text-muted-foreground">Cadastre o edital e tenha ao menos um material processado para importar.</p>
    <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>
    <div v-if="itens.length" role="status" class="space-y-2">
      <h3 class="font-medium">Resultado do lote</h3>
      <ul class="space-y-2 text-sm">
        <li v-for="item in itens" :key="item.item">
          <span>Item {{ item.item }} · {{ rotulos[item.status] ?? 'Sem resultado' }}</span>
          <span v-if="item.status === 'invalida'" class="block text-muted-foreground">Confira o assunto, o gabarito e as citações.</span>
        </li>
      </ul>
    </div>
  </Card>
</template>
