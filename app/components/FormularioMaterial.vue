<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { tiposMaterial, validarMaterial, validarPdf, lerGabarito, type CamposMaterial, type DadosMaterial, type Material } from '~/lib/material'

const props = defineProps<{
  material: Material | null
  enviarPdf: boolean
  ocupado: boolean
  admin: boolean
  assuntos: { id: string, codigo: string, nome: string }[]
}>()
const emitir = defineEmits<{ salvar: [dados: DadosMaterial, arquivo: File | null, assuntos: string[]], cancelar: [] }>()
const original = props.material
const campos = reactive<CamposMaterial>({
  tipo: original?.tipo ?? 'livro',
  titulo: original?.titulo ?? '',
  autores: original?.autores ?? '',
  edicao: original?.edicao ?? '',
  ano: original?.ano ?? '',
  descricao: original?.descricao ?? '',
  banca: original?.banca ?? '',
  estilo_referencia: original?.estilo_referencia ?? true,
})
const assuntosSelecionados = ref(original?.materiais_assuntos.map(relacao => relacao.assunto_id) ?? [])
const gabarito = ref(Object.entries(original?.gabarito_oficial ?? {}).map(([numero, resposta]) => `${numero}-${resposta}`).join(' '))
const arquivo = ref<File | null>(null)
const erro = ref('')
const validando = ref(false)
const camposTexto = [
  { id: 'titulo', nome: 'Título' },
  { id: 'autores', nome: 'Autores (opcional)' },
  { id: 'edicao', nome: 'Edição (opcional)' },
  { id: 'banca', nome: 'Banca (opcional)' },
] as const

function selecionar(evento: Event) {
  arquivo.value = (evento.target as HTMLInputElement).files?.[0] ?? null
  erro.value = ''
}

async function salvar() {
  if (validando.value || props.ocupado) return
  erro.value = ''
  const resultado = validarMaterial(campos)
  if ('erro' in resultado) {
    erro.value = resultado.erro!
    return
  }
  const dados: DadosMaterial = { ...resultado.dados }

  if (props.admin && dados.tipo === 'prova_anterior') {
    const respostas = lerGabarito(gabarito.value)
    if ('erro' in respostas) {
      erro.value = respostas.erro!
      return
    }
    dados.gabarito_oficial = respostas.dados
  }

  if (props.enviarPdf) {
    if (!arquivo.value) {
      erro.value = 'Selecione o PDF do material.'
      return
    }
    validando.value = true
    try {
      const falha = await validarPdf(arquivo.value)
      if (falha) {
        erro.value = falha
        return
      }
    }
    catch {
      erro.value = 'Não foi possível ler o arquivo selecionado.'
      return
    }
    finally {
      validando.value = false
    }
  }

  emitir('salvar', dados, arquivo.value, assuntosSelecionados.value)
}
</script>

<template>
  <Card class="gap-5 rounded-2xl p-5 sm:p-7">
    <h2 class="text-xl font-semibold">{{ enviarPdf ? material ? 'Retomar envio' : 'Adicionar material' : 'Editar material' }}</h2>
    <form class="space-y-5" @submit.prevent="salvar">
      <fieldset :disabled="ocupado || validando" class="space-y-5">
        <div v-if="enviarPdf" class="space-y-2">
          <Label for="material-arquivo">Arquivo PDF</Label>
          <input id="material-arquivo" class="min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-sm" type="file" accept=".pdf,application/pdf" aria-describedby="descricao-arquivo" required @change="selecionar">
          <p id="descricao-arquivo" class="text-sm text-muted-foreground">{{ material ? 'Selecione o mesmo arquivo para retomar o envio.' : 'Limite de 50 MB por PDF.' }}</p>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <div v-for="campo in camposTexto" :key="campo.id" class="space-y-2" :class="{ 'sm:col-span-2': campo.id === 'titulo' }">
            <Label :for="'material-' + campo.id">{{ campo.nome }}</Label>
            <Input :id="'material-' + campo.id" v-model="campos[campo.id]" class="h-11" :required="campo.id === 'titulo'" />
          </div>
          <div class="space-y-2">
            <Label for="material-tipo">Tipo</Label>
            <select id="material-tipo" v-model="campos.tipo" class="h-11 w-full rounded-lg border bg-background px-2 text-sm">
              <option v-for="(nome, tipo) in tiposMaterial" :key="tipo" :value="tipo">{{ nome }}</option>
            </select>
          </div>
          <div class="space-y-2">
            <Label for="material-ano">Ano (opcional)</Label>
            <Input id="material-ano" v-model.number="campos.ano" class="h-11" type="number" min="1900" max="2100" />
          </div>
        </div>
        <div class="space-y-2">
          <Label for="material-descricao">Descrição (opcional)</Label>
          <textarea id="material-descricao" v-model="campos.descricao" rows="3" class="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
        </div>
        <div v-if="campos.tipo === 'prova_anterior'" class="space-y-4">
          <label class="flex min-h-11 items-center gap-2 text-sm">
            <input v-model="campos.estilo_referencia" type="checkbox" class="size-4 accent-primary">
            Usar como referência de estilo
          </label>
          <div v-if="admin" class="space-y-2">
            <Label for="material-gabarito">Gabarito oficial (opcional)</Label>
            <textarea id="material-gabarito" v-model="gabarito" rows="2" aria-describedby="formato-gabarito" class="w-full rounded-lg border bg-background px-3 py-2 text-sm" />
            <p id="formato-gabarito" class="text-sm text-muted-foreground">Exemplo: 1-A 2-C 3-X. X indica questão anulada.</p>
          </div>
        </div>
        <fieldset v-if="assuntos.length" class="space-y-1">
          <legend class="text-sm font-medium">Assuntos (opcional)</legend>
          <div class="mt-2 max-h-44 overflow-auto rounded-lg border px-3">
            <label v-for="assunto in assuntos" :key="assunto.id" class="flex min-h-11 items-center gap-2 text-sm">
              <input v-model="assuntosSelecionados" :value="assunto.id" type="checkbox" class="size-4 shrink-0 accent-primary">
              {{ assunto.codigo }} · {{ assunto.nome }}
            </label>
          </div>
        </fieldset>
      </fieldset>
      <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" class="min-h-11" :disabled="ocupado || validando">
          {{ ocupado || validando ? 'Salvando…' : enviarPdf ? 'Enviar PDF' : 'Salvar alterações' }}
        </Button>
        <Button type="button" variant="outline" class="min-h-11" :disabled="ocupado || validando" @click="emitir('cancelar')">Cancelar</Button>
      </div>
    </form>
  </Card>
</template>
