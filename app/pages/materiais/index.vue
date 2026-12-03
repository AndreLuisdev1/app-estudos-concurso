<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { ErroMaterial } from '~/composables/useMateriais'
import { estadosMaterial, tiposMaterial, type DadosMaterial, type Material } from '~/lib/material'

useHead({ title: 'Materiais · Estudos da Julia' })
const { perfil } = useAcesso()
const { estado, carregar } = useEstadoApp()
const operacoes = useMateriais()
const prova = computed(() => estado.value?.onboarding.prova_id)
const { data: materiais, status, error, refresh } = useAsyncData(
  computed(() => `materiais:${perfil.value?.id}:${prova.value}`),
  async () => prova.value ? await operacoes.listar(prova.value) : [],
)
const busca = ref('')
const tipo = ref('')
const etapa = ref('')
const filtrados = computed(() => (materiais.value ?? []).filter(material =>
  material.titulo.toLocaleLowerCase('pt-BR').includes(busca.value.trim().toLocaleLowerCase('pt-BR'))
  && (!tipo.value || material.tipo === tipo.value)
  && (!etapa.value || material.status === etapa.value),
))
const formulario = ref<{ material: Material | null, enviarPdf: boolean } | null>(null)
const confirmando = ref<Material | null>(null)
const assuntosDisponiveis = ref<{ id: string, codigo: string, nome: string }[]>([])
const ocupado = ref(false)
const mensagem = ref('')
const erroAcao = ref('')

async function abrir(material: Material | null, enviarPdf: boolean) {
  if (!prova.value || ocupado.value) return
  mensagem.value = ''
  erroAcao.value = ''
  ocupado.value = true
  try {
    assuntosDisponiveis.value = await operacoes.listarAssuntos(prova.value)
    formulario.value = { material, enviarPdf }
  }
  catch (falha) {
    erroAcao.value = falha instanceof ErroMaterial ? falha.message : 'Não foi possível abrir o formulário.'
  }
  finally {
    ocupado.value = false
  }
}

function cancelar() {
  formulario.value = null
  confirmando.value = null
  erroAcao.value = ''
}

async function salvar(dados: DadosMaterial, arquivo: File | null, assuntos: string[]) {
  const atual = formulario.value
  const provaId = prova.value
  if (!atual || !provaId || ocupado.value) return

  erroAcao.value = ''
  ocupado.value = true
  try {
    if (arquivo) {
      await operacoes.enviar(provaId, dados, arquivo, assuntos, atual.material?.id)
      mensagem.value = 'Material enviado.'
    }
    else if (atual.material) {
      await operacoes.editar(provaId, atual.material.id, dados, assuntos)
      mensagem.value = 'Alterações salvas.'
    }
    await Promise.all([refresh(), carregar()])
    formulario.value = null
  }
  catch (falha) {
    erroAcao.value = falha instanceof ErroMaterial ? falha.message : 'Não foi possível salvar o material.'
    if (arquivo) await refresh()
  }
  finally {
    ocupado.value = false
  }
}

async function excluir() {
  if (ocupado.value || !confirmando.value) return
  erroAcao.value = ''
  mensagem.value = ''
  ocupado.value = true
  try {
    await operacoes.excluir(confirmando.value)
    confirmando.value = null
    mensagem.value = 'Material excluído.'
    await Promise.all([refresh(), carregar()])
  }
  catch (falha) {
    erroAcao.value = falha instanceof ErroMaterial ? falha.message : 'Não foi possível excluir o material.'
  }
  finally {
    ocupado.value = false
  }
}
</script>

<template>
  <PaginaEstudo titulo="Materiais">
    <p v-if="mensagem" role="status" class="rounded-xl bg-accent p-3 text-sm text-accent-foreground">{{ mensagem }}</p>
    <p v-if="erroAcao" role="alert" class="rounded-xl border border-destructive p-3 text-sm text-destructive">{{ erroAcao }}</p>
    <FormularioMaterial
      v-if="formulario"
      :material="formulario.material" :enviar-pdf="formulario.enviarPdf" :ocupado="ocupado"
      :admin="perfil?.papel === 'admin'" :assuntos="assuntosDisponiveis"
      @salvar="salvar" @cancelar="cancelar"
    />
    <Card v-else-if="confirmando" class="gap-4 rounded-xl p-5">
      <h2 class="text-xl font-semibold">Excluir material?</h2>
      <p class="text-sm">O PDF de “{{ confirmando.titulo }}” e os dados de ingestão serão removidos.</p>
      <div class="flex flex-wrap gap-2">
        <Button variant="destructive" class="min-h-11" :disabled="ocupado" @click="excluir">Confirmar exclusão</Button>
        <Button variant="outline" class="min-h-11" :disabled="ocupado" @click="cancelar">Cancelar</Button>
      </div>
    </Card>
    <EstadoVazio v-else-if="status === 'pending'" titulo="Carregando materiais…" />
    <EstadoVazio v-else-if="error" titulo="Não foi possível carregar os materiais.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!materiais?.length" titulo="Nenhum material ainda." frase="Você pode usar livros, apostilas, editais e provas anteriores em PDF.">
      <Button class="min-h-11" :disabled="ocupado" @click="abrir(null, true)">Adicionar o primeiro PDF</Button>
    </EstadoVazio>
    <template v-else>
      <Button class="min-h-11" :disabled="ocupado" @click="abrir(null, true)">Adicionar material</Button>
      <div class="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
        <div class="space-y-1">
          <Label for="buscar-material">Buscar por título</Label>
          <Input id="buscar-material" v-model="busca" type="search" class="h-11" />
        </div>
        <div class="space-y-1">
          <Label for="filtrar-tipo">Filtrar por tipo</Label>
          <select id="filtrar-tipo" v-model="tipo" class="h-11 w-full rounded-lg border bg-background px-2 text-sm">
            <option value="">Todos os tipos</option>
            <option v-for="(rotulo, valor) in tiposMaterial" :key="valor" :value="valor">{{ rotulo }}</option>
          </select>
        </div>
        <div class="space-y-1">
          <Label for="filtrar-estado">Filtrar por ingestão</Label>
          <select id="filtrar-estado" v-model="etapa" class="h-11 w-full rounded-lg border bg-background px-2 text-sm">
            <option value="">Todos os estados</option>
            <option v-for="(rotulo, valor) in estadosMaterial" :key="valor" :value="valor">{{ rotulo }}</option>
          </select>
        </div>
      </div>
      <EstadoVazio v-if="!filtrados.length" titulo="Nenhum material corresponde aos filtros." />
      <ul v-else class="space-y-3">
        <li v-for="material in filtrados" :key="material.id">
          <Card class="gap-2 rounded-xl p-4">
            <NuxtLink :to="`/materiais/${material.id}`" class="flex min-h-11 items-center rounded-lg font-semibold text-primary underline underline-offset-4">
              {{ material.titulo }}
            </NuxtLink>
            <p class="text-sm text-muted-foreground">
              {{ tiposMaterial[material.tipo] }} · {{ material.storage_path || material.status !== 'enviado' ? estadosMaterial[material.status] : 'Envio pendente' }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button v-if="!material.storage_path && material.status === 'enviado'" variant="outline" class="min-h-11" :disabled="ocupado" @click="abrir(material, true)">Retomar envio</Button>
              <Button variant="ghost" class="min-h-11" :aria-label="'Editar ' + material.titulo" :disabled="ocupado" @click="abrir(material, false)">Editar</Button>
              <Button variant="ghost" class="min-h-11" :aria-label="'Excluir ' + material.titulo" :disabled="ocupado" @click="confirmando = material; erroAcao = ''">Excluir</Button>
            </div>
          </Card>
        </li>
      </ul>
    </template>
  </PaginaEstudo>
</template>
