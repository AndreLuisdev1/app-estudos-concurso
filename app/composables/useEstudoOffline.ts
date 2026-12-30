import { useOnline } from '@vueuse/core'
import { acaoSincronizacao, tamanhoPacoteOffline, type EventoOffline } from '~/lib/fila-offline'
import { contaOffline, dadosOffline, definirContaOffline, type DadosOffline, type QuestaoOffline } from '~/utils/banco-offline'
import { camposCadernoOficial, paginaDoCaderno, type QuestaoComCaderno } from '~/utils/caderno-oficial'
import { baixarPdf, comPdf, localizarNumerosDeQuestoes, renderizarJpeg, type PosicaoNoPdf } from '~/utils/pdf'

export function useEstudoOffline() {
  const { $supabase } = useNuxtApp()
  const { acesso, perfil, verificar } = useAcesso()
  const { estado, carregar } = useEstadoApp()
  const { linkPdf } = useMateriais()
  const online = useOnline()
  const conta = useState<string | null>('conta-offline', () => null)
  const dados = useState<DadosOffline | null>('dados-offline', () => null)
  const carregando = useState('carregando-offline', () => true)
  const baixando = useState('baixando-offline', () => false)
  const sincronizando = useState('sincronizando-offline', () => false)
  const aviso = useState('aviso-offline', () => '')

  async function ler() {
    const id = contaOffline()
    if (conta.value !== id) {
      dados.value = null
      aviso.value = ''
    }
    conta.value = id
    carregando.value = true
    try {
      const locais = id ? await dadosOffline(id) : null
      if (conta.value === id) dados.value = locais
    }
    catch {
      if (conta.value === id) aviso.value = 'Não foi possível ler o pacote neste dispositivo.'
    }
    finally {
      if (conta.value === id) carregando.value = false
    }
  }

  async function carregarPaginas(prova: string, ids: string[]) {
    const imagens = new Map<string, NonNullable<QuestaoOffline['caderno']>>()
    if (!$supabase || !ids.length) return imagens
    const { data, error } = await $supabase.from('questoes').select(`id,${camposCadernoOficial}`)
      .eq('prova_id', prova).eq('status', 'aprovada').in('id', ids).returns<(QuestaoComCaderno & { id: string })[]>()
    if (error || data.length !== ids.length) throw new Error('Questões oficiais indisponíveis.')

    const cadernos = new Map<string, { id: string, numero: number, pagina: number }[]>()
    for (const questao of data) {
      const fonte = paginaDoCaderno(questao)
      if (!fonte) continue
      if (!cadernos.has(fonte.caminho)) cadernos.set(fonte.caminho, [])
      cadernos.get(fonte.caminho)!.push({ id: questao.id, numero: fonte.numero, pagina: fonte.pagina })
    }
    for (const [caminho, questoes] of cadernos) {
      await comPdf(await baixarPdf(await linkPdf(caminho)), async (pdf) => {
        const paginas = new Map<number, { imagem: Blob, posicoes: Map<number, PosicaoNoPdf> }>()
        for (const { id, numero, pagina } of questoes) {
          let salva = paginas.get(pagina)
          if (!salva) {
            const original = await pdf.getPage(pagina)
            salva = { imagem: await renderizarJpeg(original), posicoes: await localizarNumerosDeQuestoes(original) }
            paginas.set(pagina, salva)
          }
          imagens.set(id, { numero, pagina, imagemSalva: salva.imagem, posicaoSalva: salva.posicoes.get(numero) })
        }
      })
    }
    return imagens
  }

  async function baixar(modo: 'novas' | 'prova_real') {
    if (!$supabase || !online.value || baixando.value) return
    const id = perfil.value?.id
    if (!id) return
    baixando.value = true
    aviso.value = ''
    try {
      await carregar()
      const atual = estado.value
      if (!atual || atual.id !== id) throw new Error()
      const prova = atual.onboarding.prova_id
      const tamanho = tamanhoPacoteOffline(atual.dia.restantes_novas)
      if (!prova || !tamanho) {
        aviso.value = 'Você não tem saldo para baixar questões novas agora.'
        return
      }
      const { data, error } = await $supabase.rpc('proximas_questoes', {
        p_prova: prova, p_modo: modo, p_n: tamanho,
      }).select('id,origem,enunciado,alternativas,gabarito,justificativa,citacoes').returns<(QuestaoOffline & { origem: string })[]>()
      if (error || !Array.isArray(data) || contaOffline() !== id) throw new Error()
      const salvos = await dadosOffline(id)
      const pendentes = new Set(salvos?.fila.map(evento => evento.questao))
      const disponiveis = data.filter(questao => !pendentes.has(questao.id))
      if (!disponiveis.length) {
        aviso.value = 'Nenhuma questão nova disponível para baixar.'
        return
      }
      const imagens = await carregarPaginas(prova, disponiveis.filter(questao => questao.origem === 'oficial').map(questao => questao.id))
      if (contaOffline() !== id) return
      const locais = await dadosOffline(id, (registro) => {
        const fila = new Set(registro.fila.map(evento => evento.questao))
        const questoes: QuestaoOffline[] = disponiveis.filter(questao => !fila.has(questao.id)).map(questao => ({
          ...questao,
          modo: modo === 'prova_real' ? 'prova_real' : 'nova',
          caderno: imagens.get(questao.id),
        }))
        if (!questoes.length) return
        registro.questoes = questoes
        registro.dia = { ...atual.dia }
      })
      if (contaOffline() !== id) return
      dados.value = locais
      aviso.value = locais?.questoes.length ? 'Pacote salvo neste dispositivo.' : 'Nenhuma questão nova disponível para baixar.'
      return Boolean(locais?.questoes.length)
    }
    catch {
      if (contaOffline() === id) aviso.value = 'Não foi possível baixar o pacote. Confira a conexão e tente novamente.'
    }
    finally { baixando.value = false }
  }

  async function enfileirar(evento: EventoOffline) {
    const id = conta.value
    if (!id || contaOffline() !== id) return false
    aviso.value = ''
    let salvo = false
    try {
      const locais = await dadosOffline(id, (registro) => {
        const indice = registro.questoes.findIndex(questao => questao.id === evento.questao)
        if (indice === -1) return
        registro.questoes.splice(indice, 1)
        registro.fila.push(evento)
        salvo = true
      })
      if (contaOffline() !== id) return false
      dados.value = locais
      if (salvo && online.value) void sincronizar()
      return salvo
    }
    catch {
      aviso.value = 'Não foi possível salvar a questão neste dispositivo. Tente novamente.'
      return false
    }
  }

  async function sincronizar() {
    const id = contaOffline()
    const cliente = $supabase
    if (!cliente || !id || !online.value || sincronizando.value) return
    sincronizando.value = true
    try {
      async function enviar() {
        if (!id || !cliente || !await dadosOffline(id)) return
        const atual = await verificar()
        if (contaOffline() !== id) return
        if (atual.tipo !== 'autorizado' || atual.perfil.id !== id) {
          if (atual.tipo !== 'erro') definirContaOffline(null)
          aviso.value = 'Entre na mesma conta com conexão para enviar as questões pendentes.'
          return
        }
        acesso.value = atual
        aviso.value = ''
        while (online.value && contaOffline() === id) {
          const registro = await dadosOffline(id)
          const evento = registro?.fila[0]
          if (!evento) break
          if (contaOffline() !== id) return
          const { error } = evento.tipo === 'resposta'
            ? await cliente.rpc('registrar_resposta', {
                p_questao: evento.questao, p_alternativa: evento.alternativa,
                p_id_cliente: evento.id, p_respondida_em: evento.quando, p_modo: evento.modo ?? 'nova',
              })
            : await cliente.rpc('contestar_questao', { p_questao: evento.questao, p_motivo: evento.motivo })
          const acao = acaoSincronizacao(evento, error ? error.code || 'rede' : null)
          if (acao === 'manter') {
            if (contaOffline() === id) aviso.value = 'A fila continua neste dispositivo. Tente sincronizar novamente.'
            return
          }
          const locais = await dadosOffline(id, (atuais) => {
            const indice = atuais.fila.findIndex(item => item.id === evento.id)
            if (indice === -1) return
            atuais.fila.splice(indice, 1)
            if (acao === 'descartar') atuais.descartadas += 1
          })
          if (contaOffline() === id) dados.value = locais
        }
        if (!online.value || contaOffline() !== id) return
        await carregar()
        const atualDia = estado.value?.dia
        if (atualDia && estado.value?.id === id && contaOffline() === id) {
          const locais = await dadosOffline(id, (registro) => { registro.dia = { ...atualDia } })
          if (contaOffline() === id) dados.value = locais
        }
      }
      if (navigator.locks) await navigator.locks.request(`estudos-offline:${id}`, enviar)
      else await enviar()
    }
    catch {
      if (contaOffline() === id) aviso.value = 'Não foi possível sincronizar. A fila continua neste dispositivo.'
    }
    finally { sincronizando.value = false }
  }

  return { online, conta, dados, carregando, baixando, sincronizando, aviso, ler, baixar, enfileirar, sincronizar }
}
