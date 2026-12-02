export default defineNuxtRouteMiddleware(async (rota) => {
  if (import.meta.server) return

  const { acesso, verificar } = useAcesso()
  const { estado, carregar, limpar } = useEstadoApp()
  const anterior = acesso.value
  const atual = await verificar()

  if (anterior.tipo !== 'autorizado' || atual.tipo !== 'autorizado' || anterior.perfil.id !== atual.perfil.id) {
    limpar()
  }
  acesso.value = atual

  if (atual.tipo !== 'autorizado') {
    if (rota.path !== '/login') return navigateTo('/login', { replace: true })
    return
  }

  if (rota.path === '/' || rota.path === '/login') return navigateTo('/questoes', { replace: true })

  const admin = atual.perfil.papel === 'admin'
  if (!admin && (rota.path === '/admin' || rota.path.startsWith('/admin/'))) {
    return navigateTo('/questoes', { replace: true })
  }

  if (admin && !estado.value) await carregar()
  if (admin && estado.value?.onboarding.tem_prova === false && rota.path !== '/admin/onboarding') {
    return navigateTo('/admin/onboarding', { replace: true })
  }
})
