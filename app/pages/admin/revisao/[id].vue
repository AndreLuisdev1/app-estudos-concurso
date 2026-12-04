<script setup lang="ts">
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import type { AssuntoAdmin, CitacaoAdmin, MaterialAdmin, QuestaoAdmin } from '~/types/admin'

useHead({ title: 'Revisar questão · Estudos da Julia' })
const rota = useRoute()
const { $supabase } = useNuxtApp()
const { perfil } = useAcesso()
const { estado, carregar } = useEstadoApp()
const { linkPdf } = useMateriais()
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const id = computed(() => String(rota.params.id ?? ''))
const prova = computed(() => typeof rota.query.prova === 'string' && uuid.test(rota.query.prova) ? rota.query.prova : estado.value?.onboarding.prova_id)
const { data: dados, status, error: erroLeitura, refresh } = useAsyncData(
  computed(() => `admin:revisao:${perfil.value?.id}:${prova.value}:${id.value}`),
  async () => {
    if (!$supabase || !prova.value || !uuid.test(id.value) || perfil.value?.papel !== 'admin') return null
    const questao = await $supabase.from('questoes').select('id,enunciado,origem,status,alternativas,assunto_id,gabarito,justificativa,lote_importacao,lote_id,material_id,numero_original,questao_citacoes(material_id,trecho_id,pagina,citacao)')
      .eq('prova_id', prova.value).eq('id', id.value).maybeSingle<QuestaoAdmin>()
    if (questao.error) throw questao.error
    if (!questao.data) return null
    const [assuntos, materiais] = await Promise.all([
      $supabase.rpc('assuntos_folha', { p_prova: prova.value }),
      $supabase.from('materiais').select('id,titulo,tipo,status,estilo_referencia,gabarito_oficial,storage_path').eq('prova_id', prova.value).order('titulo').returns<MaterialAdmin[]>(),
    ])
    if (assuntos.error || materiais.error) throw new Error('Não foi possível carregar as referências.')
    return { questao: questao.data, assuntos: assuntos.data as AssuntoAdmin[], materiais: materiais.data }
  },
)

const formulario = ref<HTMLFormElement>()
const questao = ref<QuestaoAdmin>()
const editavel = computed(() => questao.value?.status === 'em_revisao')
const gerada = computed(() => questao.value?.origem === 'gerada')
const caderno = computed(() => dados.value?.materiais.find(material => material.id === questao.value?.material_id))
const gabaritoOficial = computed(() => caderno.value?.gabarito_oficial?.[String(questao.value?.numero_original)])
const podeAprovar = computed(() => gerada.value || (Boolean(gabaritoOficial.value) && gabaritoOficial.value !== 'X' && gabaritoOficial.value === questao.value?.gabarito))
const alterandoCitacoes = ref(false)
const ocupada = ref(false)
const confirmarRetirada = ref(false)
const mensagem = ref('')
const erro = ref('')
const fonte = ref<{ titulo: string, texto: string | null, pdf: string | null }>()
const carregandoFonte = ref(false)
const erroFonte = ref('')
const situacoes = { em_revisao: 'Em revisão', aprovada: 'Aprovada', contestada: 'Contestada', retirada: 'Retirada' }

watch(() => dados.value?.questao, (atual) => {
  questao.value = atual && {
    ...atual, alternativas: atual.alternativas.map(item => ({ ...item })),
    questao_citacoes: atual.questao_citacoes.map(item => ({ ...item })),
  }
  alterandoCitacoes.value = false
  confirmarRetirada.value = false
}, { immediate: true })

function tituloMaterial(idMaterial: string | null) {
  return dados.value?.materiais.find(material => material.id === idMaterial)?.titulo ?? 'Material indisponível'
}

async function conferirFonte(idMaterial: string | null, pagina: number | null) {
  if (!$supabase || !idMaterial || carregandoFonte.value) return
  const material = dados.value?.materiais.find(item => item.id === idMaterial)
  if (!material) return
  carregandoFonte.value = true
  erroFonte.value = ''
  fonte.value = undefined
  try {
    const [pdf, texto] = await Promise.all([
      material.storage_path ? linkPdf(material.storage_path).catch(() => null) : null,
      pagina ? $supabase.from('paginas_material').select('texto').eq('material_id', idMaterial).eq('pagina', pagina).maybeSingle() : null,
    ])
    if (!pdf && !texto?.data?.texto) erroFonte.value = 'A fonte não está disponível. Confira o material cadastrado.'
    else fonte.value = {
      titulo: pagina ? `${material.titulo} · Página ${pagina}` : material.titulo,
      texto: texto?.data?.texto ?? null, pdf: pdf && pagina ? `${pdf}#page=${pagina}` : pdf,
    }
  }
  finally {
    carregandoFonte.value = false
  }
}

function conferirCitacao(citacao: CitacaoAdmin) {
  return conferirFonte(citacao.material_id, citacao.pagina)
}

async function salvar(destino: Exclude<QuestaoAdmin['status'], 'contestada'>) {
  const atual = questao.value
  if (!$supabase || !atual || !editavel.value || ocupada.value) return
  if (destino !== 'retirada' && !formulario.value?.reportValidity()) return
  if (destino === 'aprovada' && !podeAprovar.value) return
  ocupada.value = true
  erro.value = ''
  mensagem.value = ''
  try {
    const corrigir = destino !== 'retirada'
    const campos = { enunciado: atual.enunciado.trim(), alternativas: atual.alternativas.map(item => ({ ...item, texto: item.texto.trim() })) }
    const assunto = dados.value?.assuntos.find(item => item.id === atual.assunto_id)
    let codigoErro: string | undefined
    if (gerada.value) {
      const citacoes = atual.questao_citacoes
      if (corrigir && alterandoCitacoes.value && (!citacoes.length || citacoes.some(item => !item.material_id || !Number.isInteger(item.pagina) || item.citacao.trim().length < 20))) {
        erro.value = 'Informe o material, a página e uma citação literal de pelo menos 20 caracteres.'
        return
      }
      const resposta = await $supabase.rpc('revisar_questao_gerada', {
        p_questao: atual.id, p_status: destino,
        p_questao_corrigida: corrigir ? { ...campos, assunto: assunto?.codigo, gabarito: atual.gabarito, justificativa: atual.justificativa.trim() } : null,
        p_citacoes: corrigir && alterandoCitacoes.value ? citacoes.map(item => ({ ...item, citacao: item.citacao.trim() })) : null,
      })
      codigoErro = resposta.error?.code
    }
    else {
      const resposta = await $supabase.from('questoes').update({ status: destino, ...(corrigir ? { ...campos, assunto_id: atual.assunto_id } : {}) })
        .eq('prova_id', prova.value!).eq('id', atual.id).eq('status', 'em_revisao').eq('origem', 'oficial').select('id').maybeSingle()
      codigoErro = resposta.error?.code ?? (resposta.data ? undefined : 'fora_da_revisao')
    }
    if (codigoErro) {
      erro.value = codigoErro === '42501' ? 'Somente o administrador pode revisar esta questão.'
        : codigoErro === 'fora_da_revisao' ? 'A questão saiu da fila de revisão. Atualize a página.'
          : codigoErro === '23505' ? 'Já existe uma questão com este conteúdo.'
            : 'Não foi possível salvar. Confira os campos, o gabarito e as fontes e tente novamente.'
      return
    }
    await Promise.all([refresh(), carregar()])
    mensagem.value = destino === 'aprovada' ? 'Questão aprovada.' : destino === 'retirada' ? 'Questão retirada.' : 'Correções salvas.'
  }
  finally {
    ocupada.value = false
  }
}
</script>

<template>
  <PaginaEstudo titulo="Revisar questão">
    <Button as-child variant="outline" class="min-h-11"><NuxtLink :to="{ path: '/admin', query: { prova } }">Voltar ao painel</NuxtLink></Button>
    <EstadoVazio v-if="status === 'pending' && !questao" titulo="Carregando a questão…" />
    <EstadoVazio v-else-if="erroLeitura && !questao" titulo="Não foi possível carregar a questão.">
      <Button variant="outline" class="min-h-11" @click="refresh()">Tentar novamente</Button>
    </EstadoVazio>
    <EstadoVazio v-else-if="!questao || !dados" titulo="Questão indisponível." />
    <Card v-else class="gap-4 p-5">
      <p class="text-sm text-muted-foreground">
        {{ gerada ? (questao.lote_importacao ? 'Lote privado' : questao.lote_id ? 'Reposição' : 'Gerada') : 'Questão oficial' }} ·
        {{ situacoes[questao.status] }}
      </p>
      <p v-if="mensagem" role="status" class="text-sm">{{ mensagem }}</p>
      <p v-if="erro" role="alert" class="text-sm text-destructive">{{ erro }}</p>

      <form ref="formulario" class="space-y-4" @submit.prevent="salvar('em_revisao')">
        <section v-if="!gerada" class="space-y-2 rounded-lg border p-3">
          <h2 class="text-lg font-semibold">Caderno oficial</h2>
          <p>{{ caderno?.titulo ?? 'Caderno indisponível' }}<span v-if="questao.numero_original"> · Questão {{ questao.numero_original }}</span></p>
          <p>Gabarito do caderno: {{ gabaritoOficial === 'X' ? 'Anulada' : gabaritoOficial ?? 'Indisponível' }}</p>
          <p v-if="editavel && !podeAprovar" class="text-sm text-muted-foreground">A aprovação exige que o gabarito da questão corresponda ao caderno.</p>
          <Button v-if="caderno?.storage_path" type="button" variant="outline" class="min-h-11" :disabled="carregandoFonte" @click="conferirFonte(caderno.id, null)">Conferir caderno</Button>
        </section>
        <fieldset :disabled="ocupada || !editavel" class="grid min-w-0 gap-3">
          <legend class="sr-only">Dados da questão</legend>
          <label for="assunto-revisao" class="text-sm font-medium">Assunto</label>
          <select id="assunto-revisao" v-model="questao.assunto_id" :required="gerada" class="min-h-11 min-w-0 rounded-md border bg-background px-3">
            <option :value="null">Selecione o assunto</option>
            <option v-for="assunto in dados.assuntos" :key="assunto.id" :value="assunto.id">{{ assunto.codigo }} {{ assunto.nome }}</option>
          </select>
          <label for="enunciado-revisao" class="text-sm font-medium">Enunciado</label>
          <textarea id="enunciado-revisao" v-model="questao.enunciado" rows="4" required :minlength="gerada ? 20 : 1" maxlength="2500" class="rounded-md border bg-background p-2" />
          <div v-for="alternativa in questao.alternativas" :key="alternativa.letra" class="grid gap-2">
            <label :for="'alternativa-' + alternativa.letra" class="text-sm font-medium">Alternativa {{ alternativa.letra }}</label>
            <textarea :id="'alternativa-' + alternativa.letra" v-model="alternativa.texto" rows="2" required maxlength="600" class="rounded-md border bg-background p-2" />
          </div>
          <template v-if="gerada">
            <label for="gabarito-revisao" class="text-sm font-medium">Gabarito</label>
            <select id="gabarito-revisao" v-model="questao.gabarito" required class="min-h-11 rounded-md border bg-background px-3">
              <option v-for="alternativa in questao.alternativas" :key="alternativa.letra">{{ alternativa.letra }}</option>
            </select>
            <label for="justificativa-revisao" class="text-sm font-medium">Justificativa</label>
            <textarea id="justificativa-revisao" v-model="questao.justificativa" rows="4" minlength="40" maxlength="2000" required class="rounded-md border bg-background p-2" />
          </template>
        </fieldset>

        <section v-if="gerada" class="space-y-3">
          <h2 class="text-lg font-semibold">Citações</h2>
          <p v-if="!questao.questao_citacoes.length" class="text-muted-foreground">Nenhuma citação disponível.</p>
          <div v-for="(citacao, indice) in questao.questao_citacoes" :key="indice" class="min-w-0 space-y-2 rounded-lg border p-3">
            <template v-if="alterandoCitacoes">
              <label class="grid gap-1 text-sm">Material da citação {{ indice + 1 }}
                <select v-model="citacao.material_id" required class="min-h-11 rounded-md border bg-background px-2" @change="citacao.trecho_id = null">
                  <option :value="null">Selecione um material pronto</option>
                  <option v-for="material in dados.materiais.filter(item => item.status === 'pronto')" :key="material.id" :value="material.id">{{ material.titulo }}</option>
                </select>
              </label>
              <label class="grid gap-1 text-sm">Página da citação {{ indice + 1 }}
                <input v-model.number="citacao.pagina" type="number" min="1" required class="min-h-11 rounded-md border bg-background px-2" @change="citacao.trecho_id = null">
              </label>
              <label class="grid gap-1 text-sm">Texto da citação {{ indice + 1 }}
                <textarea v-model="citacao.citacao" required minlength="20" maxlength="600" class="rounded-md border bg-background p-2" @change="citacao.trecho_id = null" />
              </label>
              <Button type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="questao.questao_citacoes.splice(indice, 1)">Remover citação</Button>
            </template>
            <template v-else>
              <p class="text-sm font-medium">{{ tituloMaterial(citacao.material_id) }}<span v-if="citacao.pagina"> · Página {{ citacao.pagina }}</span></p>
              <blockquote class="wrap-anywhere border-l-2 pl-3">{{ citacao.citacao }}</blockquote>
            </template>
            <Button v-if="citacao.material_id && citacao.pagina" type="button" variant="outline" class="min-h-11" :disabled="carregandoFonte" @click="conferirCitacao(citacao)">Conferir página</Button>
          </div>
          <Button v-if="editavel && !alterandoCitacoes" type="button" variant="outline" class="min-h-11" @click="alterandoCitacoes = true">Editar citações</Button>
          <Button v-if="alterandoCitacoes && questao.questao_citacoes.length < 6" type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="questao.questao_citacoes.push({ material_id: null, pagina: null, trecho_id: null, citacao: '' })">Adicionar citação</Button>
        </section>

        <p v-if="carregandoFonte" role="status">Carregando a fonte…</p>
        <p v-if="erroFonte" role="alert" class="text-sm text-destructive">{{ erroFonte }}</p>
        <section v-if="fonte" aria-live="polite" class="min-w-0 space-y-2 rounded-lg border p-3">
          <h2 class="font-semibold">{{ fonte.titulo }}</h2>
          <p v-if="fonte.texto" class="max-h-72 overflow-auto wrap-anywhere whitespace-pre-wrap">{{ fonte.texto }}</p>
          <Button v-if="fonte.pdf" as-child variant="outline" class="min-h-11"><a :href="fonte.pdf" target="_blank" rel="noopener noreferrer">Abrir PDF original</a></Button>
        </section>

        <div v-if="editavel" class="flex flex-wrap gap-2">
          <Button type="submit" variant="outline" class="min-h-11" :disabled="ocupada">Salvar correções</Button>
          <Button type="button" class="min-h-11" :disabled="ocupada || !podeAprovar" @click="salvar('aprovada')">Aprovar questão</Button>
          <Button type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="confirmarRetirada = true">Retirar questão</Button>
        </div>
        <div v-if="confirmarRetirada" class="space-y-2 rounded-lg border p-3">
          <p>Confirme a retirada desta questão da fila de revisão.</p>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="destructive" class="min-h-11" :disabled="ocupada" @click="salvar('retirada')">Confirmar retirada</Button>
            <Button type="button" variant="outline" class="min-h-11" :disabled="ocupada" @click="confirmarRetirada = false">Cancelar</Button>
          </div>
        </div>
      </form>
    </Card>
  </PaginaEstudo>
</template>
