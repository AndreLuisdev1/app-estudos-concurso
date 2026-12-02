interface Perfil {
  id: string
  nome: string
  papel: 'admin' | 'estudante'
}

type Acesso =
  | { tipo: 'carregando' | 'sem_sessao' | 'sem_perfil' | 'erro' | 'sem_configuracao' }
  | { tipo: 'autorizado', perfil: Perfil }

export function useAcesso() {
  const { $supabase } = useNuxtApp()
  const acesso = useState<Acesso>('acesso', () => ({ tipo: 'carregando' }))
  const perfil = computed(() => acesso.value.tipo === 'autorizado' ? acesso.value.perfil : null)

  async function verificar(): Promise<Acesso> {
    if (!$supabase) return { tipo: 'sem_configuracao' }
    const { data, error } = await $supabase.auth.getSession()
    if (error) return { tipo: 'erro' }
    if (!data.session) return { tipo: 'sem_sessao' }

    const resultado = await $supabase.from('perfis')
      .select('id,nome,papel')
      .eq('id', data.session.user.id)
      .maybeSingle<Perfil>()
    if (resultado.error) return { tipo: 'erro' }
    if (!resultado.data) return { tipo: 'sem_perfil' }
    return { tipo: 'autorizado', perfil: resultado.data }
  }

  return { acesso, perfil, verificar }
}
