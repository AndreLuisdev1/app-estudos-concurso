interface Onboarding {
  prova_id: string | null
  nome: string | null
  tem_prova: boolean
  folhas: number
  materiais_prontos: number
  provas_anteriores: number
  estoque_gerado: number
  deficit_estoque: number
  proximo_passo: string
}

export interface Dia {
  meta: number
  respondidas_hoje: number
  novas_hoje: number
  limite_novas: number
  restantes_novas: number
  sequencia: number
  sequencia_status: 'garantida_hoje' | 'em_risco' | 'protegida' | 'perdida' | 'sem_sequencia'
  protecoes: number
  xp_total: number
  xp_nivel_atual: number
  xp_proximo_nivel: number
  nivel: number
  treino_pendentes: number
  lembrete: 'comece_hoje' | 'meta_pendente' | 'faca_treino' | 'meta_cumprida'
}

export function useEstadoApp() {
  const { $supabase } = useNuxtApp()
  const { perfil } = useAcesso()
  const id = computed(() => perfil.value?.id)
  const cache = useState<{ id: string, onboarding: Onboarding, dia: Dia } | null>('estado-app', () => null)
  const estado = computed(() => cache.value?.id === id.value ? cache.value : null)
  const carregando = useState('carregando-estado', () => false)
  const erro = useState<'acesso' | 'conexao' | null>('erro-estado', () => null)

  async function carregar() {
    const usuario = id.value
    if (!$supabase || !usuario) return

    carregando.value = true
    erro.value = null
    try {
      const [onboarding, dia] = await Promise.all([
        $supabase.rpc('estado_onboarding').single<Onboarding>(),
        $supabase.rpc('estado_do_dia').single<Dia>(),
      ])
      if (id.value !== usuario) return

      if (onboarding.error || dia.error) {
        cache.value = null
        erro.value = onboarding.error?.code === '42501' || dia.error?.code === '42501'
          ? 'acesso'
          : 'conexao'
        return
      }
      cache.value = { id: usuario, onboarding: onboarding.data, dia: dia.data }
    }
    finally {
      if (id.value === usuario) carregando.value = false
    }
  }

  function limpar() {
    cache.value = null
    erro.value = null
    carregando.value = false
  }

  return { estado, carregando, erro, carregar, limpar }
}
