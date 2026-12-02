<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { lerEdital, type AssuntoEdital } from '~/lib/edital'
import type { DadosProva } from '~/types/prova'

defineProps<{ salvando: boolean }>()
const emitir = defineEmits<{ salvar: [dados: DadosProva, assuntos: AssuntoEdital[]] }>()
const formulario = reactive({
  nome: '', orgao: '', banca: '', cargo: '', edital_ref: '', data_prova: '', estilo_banca: '',
  formato: 'multipla_escolha' as DadosProva['formato'],
  num_alternativas: 5, questoes_na_prova: '' as number | '', meta_questoes_dia: 20, limite_novas_dia: 20,
})
const campos = [
  { chave: 'nome', nome: 'Nome da prova' },
  { chave: 'orgao', nome: 'Órgão' },
  { chave: 'banca', nome: 'Banca' },
  { chave: 'cargo', nome: 'Cargo' },
  { chave: 'edital_ref', nome: 'Referência do edital' },
] as const
const assuntos = ref<AssuntoEdital[]>([])
const erro = ref('')
const aviso = ref('')

watch(() => formulario.formato, (formato) => {
  if (formato === 'certo_errado') formulario.num_alternativas = 2
}, { flush: 'sync' })

async function abrirArquivo(evento: Event) {
  const campo = evento.target as HTMLInputElement
  const arquivo = campo.files?.[0]
  if (!arquivo) return
  campo.value = ''
  erro.value = ''
  aviso.value = ''
  try {
    const resultado = lerEdital(await arquivo.text())
    if ('erro' in resultado) {
      erro.value = resultado.erro
      return
    }
    const prova = resultado.prova
    if (!prova) {
      erro.value = 'Este arquivo não traz os dados da prova. Você pode preenchê-los aqui.'
      assuntos.value = resultado.assuntos
      return
    }
    for (const { chave } of campos) {
      const valor = prova[chave]
      if (typeof valor === 'string') formulario[chave] = valor
    }
    if (typeof prova.data_prova === 'string') formulario.data_prova = prova.data_prova
    if (typeof prova.estilo_banca === 'string') formulario.estilo_banca = prova.estilo_banca
    if (prova.formato === 'multipla_escolha' || prova.formato === 'certo_errado') formulario.formato = prova.formato
    if (typeof prova.num_alternativas === 'number' && formulario.formato === 'multipla_escolha') {
      formulario.num_alternativas = prova.num_alternativas
    }
    if (typeof prova.questoes_na_prova === 'number') formulario.questoes_na_prova = prova.questoes_na_prova
    if (typeof prova.meta_questoes_dia === 'number') formulario.meta_questoes_dia = prova.meta_questoes_dia
    if (typeof prova.limite_novas_dia === 'number') formulario.limite_novas_dia = prova.limite_novas_dia
    assuntos.value = resultado.assuntos
    aviso.value = 'Confira os dados preenchidos. Os assuntos ficarão disponíveis para revisar na etapa do edital.'
  }
  catch {
    erro.value = 'Não foi possível ler o arquivo.'
  }
}

function salvar() {
  erro.value = ''
  if (!formulario.nome.trim()) {
    erro.value = 'Informe o nome da prova.'
    return
  }
  emitir('salvar', {
    ...formulario,
    nome: formulario.nome.trim(),
    orgao: formulario.orgao.trim() || null,
    banca: formulario.banca.trim() || null,
    cargo: formulario.cargo.trim() || null,
    edital_ref: formulario.edital_ref.trim() || null,
    data_prova: formulario.data_prova || null,
    estilo_banca: formulario.estilo_banca.trim(),
    num_alternativas: Number(formulario.num_alternativas),
    questoes_na_prova: formulario.questoes_na_prova === '' ? null : Number(formulario.questoes_na_prova),
    meta_questoes_dia: Number(formulario.meta_questoes_dia),
    limite_novas_dia: Number(formulario.limite_novas_dia),
  }, assuntos.value)
}
</script>

<template>
  <Card class="gap-5 rounded-2xl p-5 sm:p-7">
    <div class="space-y-1">
      <h2 class="text-xl font-semibold">Criar a prova</h2>
      <p class="text-sm text-muted-foreground">Cadastre uma prova para liberar os estudos.</p>
    </div>

    <form class="space-y-5" @submit.prevent="salvar">
      <fieldset :disabled="salvando" class="space-y-5">
        <div class="grid gap-4 sm:grid-cols-2">
          <div v-for="campo in campos" :key="campo.chave" class="space-y-2" :class="{ 'sm:col-span-2': campo.chave === 'nome' }">
            <Label :for="'prova-' + campo.chave">{{ campo.nome }}</Label>
            <Input :id="'prova-' + campo.chave" v-model="formulario[campo.chave]" class="h-11" :required="campo.chave === 'nome'" />
          </div>
          <div class="space-y-2">
            <Label for="prova-data">Data da prova (opcional)</Label>
            <Input id="prova-data" v-model="formulario.data_prova" class="h-11" type="date" />
          </div>
          <div class="space-y-2">
            <Label for="prova-formato">Formato</Label>
            <select id="prova-formato" v-model="formulario.formato" class="h-11 w-full rounded-lg border bg-background px-2 text-sm">
              <option value="multipla_escolha">Múltipla escolha</option>
              <option value="certo_errado">Certo ou errado</option>
            </select>
          </div>
          <div class="space-y-2">
            <Label for="prova-alternativas">Número de alternativas</Label>
            <Input id="prova-alternativas" v-model.number="formulario.num_alternativas" class="h-11" type="number" min="2" max="6" required :disabled="formulario.formato === 'certo_errado'" />
          </div>
          <div class="space-y-2">
            <Label for="prova-questoes">Número de questões (opcional)</Label>
            <Input id="prova-questoes" v-model.number="formulario.questoes_na_prova" class="h-11" type="number" min="1" max="32767" />
          </div>
          <div class="space-y-2">
            <Label for="prova-meta">Meta diária de respostas</Label>
            <Input id="prova-meta" v-model.number="formulario.meta_questoes_dia" class="h-11" type="number" min="1" max="100" required />
          </div>
          <div class="space-y-2">
            <Label for="prova-limite">Teto diário de questões novas</Label>
            <Input id="prova-limite" v-model.number="formulario.limite_novas_dia" class="h-11" type="number" min="1" max="200" required />
          </div>
        </div>
        <div class="space-y-2">
          <Label for="prova-estilo">Notas de estilo</Label>
          <textarea id="prova-estilo" v-model="formulario.estilo_banca" rows="3" class="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </div>
        <details>
          <summary class="flex min-h-11 cursor-pointer items-center font-medium text-primary">Preencher com arquivo JSON</summary>
          <Label for="prova-json">Arquivo com dados da prova e assuntos</Label>
          <input id="prova-json" class="mt-2 min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-sm" type="file" accept=".json,application/json" @change="abrirArquivo">
        </details>
      </fieldset>
      <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>
      <p v-if="aviso" role="status" class="text-sm text-muted-foreground">{{ aviso }}</p>
      <Button type="submit" class="min-h-11" :disabled="salvando">{{ salvando ? 'Salvando…' : 'Criar rascunho' }}</Button>
    </form>
  </Card>
</template>
