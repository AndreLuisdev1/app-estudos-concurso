<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { lerEdital, validarAssuntos, type AssuntoEdital } from '~/lib/edital'

type Linha = Omit<AssuntoEdital, 'filhos'> & { id: string, pai_id: string | null }

const props = defineProps<{ prova: string, sugestao: AssuntoEdital[] }>()
const emitir = defineEmits<{ salvo: [] }>()
const { $supabase } = useNuxtApp()
const arvore = ref<AssuntoEdital[]>([])
const json = ref('')
const jsonConferido = ref('')
const modo = ref<'json' | 'manual'>('json')
const alterado = ref(false)
const erro = ref('')
const salvando = ref(false)
const editando = ref('')
const campos = reactive({ codigo: '', nome: '', descricao: '', peso: '', pai: '' })
const itens = computed(() => listar(arvore.value))

const { data: linhas, status, error: erroLeitura, refresh } = useAsyncData(
  'edital:' + props.prova,
  async () => {
    if (!$supabase) return []
    const resposta = await $supabase.from('assuntos')
      .select('id,pai_id,codigo,nome,descricao,peso')
      .eq('prova_id', props.prova).eq('ativo', true).order('ordem').order('codigo')
      .returns<Linha[]>()
    if (resposta.error) throw resposta.error
    return resposta.data
  },
)

watch(linhas, (dados) => {
  if (!dados || alterado.value) return
  if (dados.length === 0 && props.sugestao.length) {
    json.value = JSON.stringify(props.sugestao, null, 2)
    previsualizar()
    return
  }
  const nos = new Map(dados.map(linha => [
    linha.id, { codigo: linha.codigo, nome: linha.nome, descricao: linha.descricao, peso: linha.peso } as AssuntoEdital,
  ]))
  const raizes: AssuntoEdital[] = []
  for (const linha of dados) {
    const no = nos.get(linha.id)!
    const pai = linha.pai_id ? nos.get(linha.pai_id) : undefined
    if (pai) (pai.filhos ??= []).push(no)
    else raizes.push(no)
  }
  arvore.value = raizes
}, { immediate: true })

interface ItemArvore { no: AssuntoEdital, nivel: number }
function listar(nos: AssuntoEdital[], nivel = 0): ItemArvore[] {
  return nos.flatMap(no => [{ no, nivel }, ...listar(no.filhos ?? [], nivel + 1)])
}

function limparCampos() {
  Object.assign(campos, { codigo: '', nome: '', descricao: '', peso: '', pai: '' })
  editando.value = ''
}

async function abrirArquivo(evento: Event) {
  const campo = evento.target as HTMLInputElement
  const arquivo = campo.files?.[0]
  if (!arquivo) return
  campo.value = ''
  try {
    json.value = await arquivo.text()
    previsualizar()
  }
  catch {
    erro.value = 'Não foi possível ler o arquivo.'
  }
}

function previsualizar() {
  const resultado = lerEdital(json.value)
  if ('erro' in resultado) {
    erro.value = resultado.erro
    return
  }
  erro.value = ''
  arvore.value = resultado.assuntos
  jsonConferido.value = json.value
  alterado.value = true
  limparCampos()
}

function editar(no: AssuntoEdital) {
  modo.value = 'manual'
  erro.value = ''
  editando.value = no.codigo
  Object.assign(campos, { codigo: no.codigo, nome: no.nome, descricao: no.descricao ?? '', peso: no.peso?.toString() ?? '' })
  void nextTick(() => document.getElementById('assunto-nome')?.focus())
}

function aplicarAssunto() {
  const copia = JSON.parse(JSON.stringify(arvore.value)) as AssuntoEdital[]
  const nos = listar(copia).map(item => item.no)
  const valores: AssuntoEdital = {
    codigo: campos.codigo.trim(), nome: campos.nome, descricao: campos.descricao.trim() || null,
    peso: campos.peso === '' ? null : Number(campos.peso),
  }

  if (editando.value) {
    const destino = nos.find(no => no.codigo === editando.value)
    if (!destino) return
    Object.assign(destino, valores)
  }
  else {
    const pai = nos.find(no => no.codigo === campos.pai)
    if (pai) (pai.filhos ??= []).push(valores)
    else copia.push(valores)
  }

  const resultado = validarAssuntos(copia)
  if ('erro' in resultado) {
    erro.value = resultado.erro
    return
  }
  erro.value = ''
  arvore.value = resultado.assuntos
  alterado.value = true
  limparCampos()
}

async function salvar() {
  if (!$supabase || salvando.value) return
  const resultado = validarAssuntos(arvore.value)
  if ('erro' in resultado) {
    erro.value = resultado.erro
    return
  }

  erro.value = ''
  salvando.value = true
  try {
    const resposta = await $supabase.rpc('importar_edital', { p_prova: props.prova, p_assuntos: resultado.assuntos })
    if (resposta.error) {
      erro.value = resposta.error.code === '42501'
        ? 'Somente o administrador pode salvar o edital.'
        : resposta.error.code === '22023'
          ? 'Confira os códigos e os campos dos assuntos antes de tentar novamente.'
          : 'Não foi possível salvar o edital. Tente novamente.'
      return
    }
    await refresh()
    alterado.value = false
    emitir('salvo')
  }
  finally {
    salvando.value = false
  }
}
</script>

<template>
  <EstadoVazio v-if="status === 'pending'" titulo="Carregando o edital…" />
  <EstadoVazio v-else-if="erroLeitura" titulo="Não foi possível carregar o edital.">
    <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
  </EstadoVazio>
  <Card v-else class="gap-5 rounded-2xl p-5 sm:p-7">
    <h2 class="text-xl font-semibold">Importar o edital</h2>
    <div role="group" aria-label="Como preparar o edital" class="flex flex-wrap gap-2">
      <Button :variant="modo === 'json' ? 'default' : 'outline'" class="min-h-11" :aria-pressed="modo === 'json'" :disabled="salvando" @click="modo = 'json'; erro = ''">
        Importar JSON
      </Button>
      <Button :variant="modo === 'manual' ? 'default' : 'outline'" class="min-h-11" :aria-pressed="modo === 'manual'" :disabled="salvando" @click="modo = 'manual'; erro = ''">
        Editar manualmente
      </Button>
    </div>

    <fieldset v-if="modo === 'json'" :disabled="salvando" class="space-y-3">
      <Label for="edital-json">JSON do edital</Label>
      <textarea id="edital-json" v-model="json" rows="6" spellcheck="false" class="mt-1 w-full rounded-lg border bg-background px-3 py-2 font-mono text-sm" />
      <div class="space-y-2">
        <Label for="edital-arquivo">Arquivo JSON do edital</Label>
        <input id="edital-arquivo" class="min-h-11 w-full rounded-lg border bg-background px-3 py-2 text-sm" type="file" accept=".json,application/json" @change="abrirArquivo">
      </div>
      <Button variant="outline" class="min-h-11" :disabled="!json.trim()" @click="previsualizar">Pré-visualizar JSON</Button>
    </fieldset>

    <form v-else class="space-y-4 rounded-xl border bg-background p-4" @submit.prevent="aplicarAssunto">
      <fieldset :disabled="salvando" class="grid gap-3 sm:grid-cols-2">
        <div v-if="!editando" class="space-y-2 sm:col-span-2">
          <Label for="assunto-pai">Assunto pai</Label>
          <select id="assunto-pai" v-model="campos.pai" class="h-11 w-full rounded-lg border bg-card px-2 text-sm">
            <option value="">Nenhum (assunto principal)</option>
            <option v-for="{ no } in itens" :key="no.codigo" :value="no.codigo">{{ no.codigo }} · {{ no.nome }}</option>
          </select>
        </div>
        <div class="space-y-2">
          <Label for="assunto-codigo">Código do assunto</Label>
          <Input id="assunto-codigo" v-model="campos.codigo" class="h-11 bg-card" required :readonly="Boolean(editando)" />
        </div>
        <div class="space-y-2">
          <Label for="assunto-nome">Nome do assunto</Label>
          <Input id="assunto-nome" v-model="campos.nome" class="h-11 bg-card" required />
        </div>
        <div class="space-y-2">
          <Label for="assunto-descricao">Descrição (opcional)</Label>
          <Input id="assunto-descricao" v-model="campos.descricao" class="h-11 bg-card" />
        </div>
        <div class="space-y-2">
          <Label for="assunto-peso">Peso (opcional)</Label>
          <Input id="assunto-peso" v-model="campos.peso" class="h-11 bg-card" type="number" min="0.01" max="9999.99" step="0.01" />
        </div>
      </fieldset>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" class="min-h-11" :disabled="salvando">{{ editando ? 'Atualizar assunto' : 'Adicionar assunto' }}</Button>
        <Button v-if="editando" type="button" variant="ghost" class="min-h-11" :disabled="salvando" @click="limparCampos">Cancelar edição</Button>
      </div>
    </form>

    <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>
    <section v-if="itens.length" aria-label="Prévia da árvore de assuntos" class="space-y-2">
      <h3 class="font-semibold">Prévia da árvore</h3>
      <p class="text-sm text-muted-foreground" role="status">
        {{ itens.length }} {{ itens.length === 1 ? 'assunto' : 'assuntos' }}. Os códigos já cadastrados serão atualizados e os omitidos serão mantidos.
      </p>
      <ul class="divide-y rounded-xl border px-3">
        <li
          v-for="{ no, nivel } in itens" :key="no.codigo" class="flex min-h-11 flex-wrap items-center justify-between gap-x-2 py-1"
          :style="{ paddingInlineStart: Math.min(nivel, 4) * 0.75 + 'rem' }"
        >
          <span class="min-w-0 wrap-anywhere text-sm">{{ no.codigo }} · {{ no.nome }}</span>
          <Button type="button" variant="ghost" class="min-h-11" :aria-label="'Editar assunto ' + no.codigo" :disabled="salvando" @click="editar(no)">Editar</Button>
        </li>
      </ul>
    </section>
    <p v-else class="text-sm text-muted-foreground">Nenhum assunto na prévia.</p>

    <Button class="min-h-11 self-start" :disabled="!alterado || salvando || (modo === 'json' && json !== jsonConferido)" @click="salvar">
      {{ salvando ? 'Salvando…' : 'Salvar edital' }}
    </Button>
  </Card>
</template>
