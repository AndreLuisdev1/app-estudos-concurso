export function useSair() {
  const { $supabase } = useNuxtApp()
  const { acesso } = useAcesso()
  const { limpar } = useEstadoApp()
  const saindo = ref(false)
  const erroAoSair = ref(false)

  async function sair() {
    if (!$supabase || saindo.value) return
    saindo.value = true
    erroAoSair.value = false
    const { error } = await $supabase.auth.signOut({ scope: 'local' })
    saindo.value = false
    if (error) {
      erroAoSair.value = true
      return
    }
    acesso.value = { tipo: 'sem_sessao' }
    limpar()
    await navigateTo('/login', { replace: true })
  }

  return { sair, saindo, erroAoSair }
}
