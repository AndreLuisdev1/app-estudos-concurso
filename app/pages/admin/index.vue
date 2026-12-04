<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import type { DesempenhoAdmin, EstoqueAdmin, MaterialAdmin, QuestaoAdmin } from '~/types/admin'

useHead({ title: 'Administração · Estudos da Julia' })
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado } = useEstadoApp()
const rota = useRoute()
const selecionada = ref(typeof rota.query.prova === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rota.query.prova)
  ? rota.query.prova : estado.value?.onboarding.prova_id ?? '')
const prova = computed(() => selecionada.value || estado.value?.onboarding.prova_id || '')
const filtro = ref<'em_revisao' | 'aprovada'>('em_revisao')
const pagina = ref(0)
const porPagina = 20

const { data: provas, error: erroProvas, refresh: atualizarProvas } = useAsyncData(
  computed(() => `admin:provas:${perfil.value?.id}`),
  async () => {
    if (!$supabase || perfil.value?.papel !== 'admin') return []
    const { data, error } = await $supabase.from('provas').select('id,nome').order('nome')
    if (error) throw error
    return data
  },
)

const { data: painel, status, error, refresh } = useAsyncData(
  computed(() => `admin:painel:${perfil.value?.id}:${prova.value}`),
  async () => {
    if (!$supabase || !prova.value || perfil.value?.papel !== 'admin') return null
    const id = prova.value
    const [atual, onboarding, importadas, materiais, estoque, desempenho] = await Promise.all([
      $supabase.from('provas').select('id,banca,geracao_ativa,estilo_banca').eq('id', id).single(),
      $supabase.rpc('estado_onboarding', { p_prova: id }).single<{ folhas: number, materiais_prontos: number }>(),
      $supabase.from('questoes').select('id', { count: 'exact', head: true }).eq('prova_id', id).not('lote_importacao', 'is', null),
      $supabase.from('materiais').select('id,titulo,tipo,status,estilo_referencia,gabarito_oficial,storage_path').eq('prova_id', id).eq('tipo', 'prova_anterior').order('titulo').returns<MaterialAdmin[]>(),
      $supabase.rpc('estoque_admin', { p_prova: id }),
      $supabase.rpc('desempenho_por_assunto', { p_prova: id }),
    ])
    if (atual.error || onboarding.error || importadas.error || materiais.error || estoque.error || desempenho.error) {
      throw new Error('Não foi possível carregar o painel.')
    }
    return { prova: atual.data, podeImportar: onboarding.data.folhas > 0 && onboarding.data.materiais_prontos > 0,
      temLote: (importadas.count ?? 0) > 0, materiais: materiais.data, estoque: estoque.data as EstoqueAdmin[], desempenho: (desempenho.data as DesempenhoAdmin[]).filter(linha => linha.total > 0) }
  },
)

const { data: fila, status: estadoFila, error: erroFila, refresh: atualizarFila } = useAsyncData(
  computed(() => `admin:fila:${perfil.value?.id}:${prova.value}:${filtro.value}:${pagina.value}`),
  async () => {
    if (!$supabase || !prova.value || perfil.value?.papel !== 'admin') return { questoes: [], total: 0 }
    const inicio = pagina.value * porPagina
    const { data, count, error } = await $supabase.from('questoes').select('id,enunciado,origem', { count: 'exact' })
      .eq('prova_id', prova.value).eq('status', filtro.value).order('criado_em', { ascending: false }).order('id')
      .range(inicio, inicio + porPagina - 1).returns<Pick<QuestaoAdmin, 'id' | 'enunciado' | 'origem'>[]>()
    if (error) throw error
    return { questoes: data, total: count ?? 0 }
  },
)

async function atualizarAposImportacao() {
  filtro.value = 'em_revisao'
  pagina.value = 0
  await Promise.all([refresh(), atualizarFila()])
}
</script>

<template>
  <PaginaEstudo titulo="Administração">
    <div class="flex flex-wrap items-end gap-3">
      <div v-if="provas?.length" class="grid min-w-0 grow gap-2 sm:grow-0">
        <label for="prova-admin" class="text-sm font-medium">Prova</label>
        <select id="prova-admin" v-model="selecionada" class="min-h-11 w-full max-w-sm rounded-md border bg-background px-3 text-sm" @change="pagina = 0">
          <option :value="estado?.onboarding.prova_id ?? ''">{{ estado?.onboarding.nome ?? 'Prova atual' }} (atual)</option>
          <option v-for="outra in provas.filter(item => item.id !== estado?.onboarding.prova_id)" :key="outra.id" :value="outra.id">{{ outra.nome }}</option>
        </select>
      </div>
      <Button as-child variant="outline" class="min-h-11"><NuxtLink to="/admin/onboarding">Configurar prova</NuxtLink></Button>
    </div>

    <EstadoVazio v-if="status === 'pending' && painel?.prova.id !== prova" titulo="Carregando a administração…" />
    <EstadoVazio v-else-if="error || erroProvas" titulo="Não foi possível carregar a administração.">
      <Button variant="outline" class="min-h-11" @click="refresh(); atualizarProvas()">Tentar novamente</Button>
    </EstadoVazio>
    <template v-else-if="painel">
      <AdminImportacao :key="prova" :prova="prova" :disponivel="painel.podeImportar" :tem-lote="painel.temLote" @importado="atualizarAposImportacao" />

      <Card id="revisao" class="gap-4 p-5">
        <h2 class="text-xl font-semibold">Revisão de questões</h2>
        <div class="grid max-w-xs gap-2">
          <label for="filtro-admin" class="text-sm font-medium">Situação</label>
          <select id="filtro-admin" v-model="filtro" class="min-h-11 rounded-md border bg-background px-3 text-sm" @change="pagina = 0">
            <option value="em_revisao">Em revisão</option>
            <option value="aprovada">Aprovadas</option>
          </select>
        </div>
        <p v-if="estadoFila === 'pending'" role="status" class="text-muted-foreground">Carregando questões…</p>
        <div v-else-if="erroFila">
          <p role="alert">Não foi possível carregar as questões.</p>
          <Button variant="outline" class="min-h-11" @click="atualizarFila()">Tentar novamente</Button>
        </div>
        <p v-else-if="!fila?.questoes.length" class="text-muted-foreground">{{ filtro === 'em_revisao' ? 'Nenhuma questão em revisão.' : 'Ainda não há questões aprovadas.' }}</p>
        <ul v-else class="divide-y">
          <li v-for="questao in fila.questoes" :key="questao.id" class="py-1">
            <NuxtLink :to="{ path: '/admin/revisao/' + questao.id, query: { prova } }" class="flex min-h-11 flex-col justify-center gap-1 rounded-md px-2 py-2 hover:bg-muted">
              <span class="wrap-break-word font-medium">{{ questao.enunciado }}</span>
              <span class="text-sm text-muted-foreground">{{ questao.origem === 'oficial' ? 'Oficial' : 'Gerada' }}</span>
            </NuxtLink>
          </li>
        </ul>
        <div v-if="pagina || (fila?.total ?? 0) > porPagina" class="flex flex-wrap items-center gap-2">
          <Button variant="outline" class="min-h-11" :disabled="!pagina" @click="pagina--">Anterior</Button>
          <span class="text-sm">Página {{ pagina + 1 }}</span>
          <Button variant="outline" class="min-h-11" :disabled="(pagina + 1) * porPagina >= (fila?.total ?? 0)" @click="pagina++">Próxima</Button>
        </div>
      </Card>

      <Card class="gap-4 p-5">
        <h2 class="text-xl font-semibold">Estoque por assunto</h2>
        <p v-if="!painel.estoque.length" class="text-muted-foreground">O edital ainda não foi cadastrado.</p>
        <dl v-else class="grid gap-3 sm:grid-cols-2">
          <div v-for="linha in painel.estoque" :key="linha.assunto_id ?? 'sem-assunto'" class="rounded-lg border p-3">
            <dt class="font-medium">{{ linha.codigo }} {{ linha.nome ?? 'Sem assunto' }}</dt>
            <dd class="text-sm text-muted-foreground">{{ linha.aprovadas }} aprovadas · {{ linha.pendentes }} pendentes</dd>
          </div>
        </dl>
        <h3 class="font-medium">Desempenho da sua conta</h3>
        <p v-if="!painel.desempenho.length" class="text-sm text-muted-foreground">Ainda não há respostas da sua conta nesta prova.</p>
        <dl v-else class="grid gap-3 sm:grid-cols-2">
          <div v-for="linha in painel.desempenho" :key="linha.assunto_id" class="rounded-lg border p-3">
            <dt class="font-medium">{{ linha.nome }}</dt>
            <dd class="text-sm text-muted-foreground">{{ linha.acertos }} acertos em {{ linha.total }} respostas</dd>
          </div>
        </dl>
      </Card>

      <AdminOperacao :key="prova" :prova="painel.prova" :materiais="painel.materiais" @alterado="refresh()" />
    </template>
    <EstadoVazio v-else titulo="Configuração da prova" frase="Cadastre ou ative uma prova para abrir o painel." />
  </PaginaEstudo>
</template>
