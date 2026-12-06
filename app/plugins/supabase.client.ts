import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export default defineNuxtPlugin<{ supabase: SupabaseClient | null }>(() => {
  const { supabaseUrl, supabaseKey } = useRuntimeConfig().public
  if (!supabaseUrl || !supabaseKey) return { provide: { supabase: null } }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey, { auth: { flowType: 'pkce' } })
    const router = useRouter()
    supabase.auth.onAuthStateChange((evento) => {
      if (evento !== 'SIGNED_OUT') return
      definirContaOffline(null)
      if (router.currentRoute.value.path !== '/login') {
        setTimeout(() => { void router.replace('/login') })
      }
    })
    return { provide: { supabase } }
  }
  catch {
    return { provide: { supabase: null } }
  }
})
