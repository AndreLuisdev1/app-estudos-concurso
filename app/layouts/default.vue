<script setup lang="ts">
import { BookOpen, ChartNoAxesColumn, GraduationCap, LogOut, Moon, Shield, Sun } from '@lucide/vue'
import { Button } from '~/components/ui/button'

const { perfil } = useAcesso()
const { estado, carregando, erro, carregar } = useEstadoApp()
const { sair, saindo, erroAoSair } = useSair()
const escuro = useState<boolean>('tema-escuro')
const { $alternarTema } = useNuxtApp()
const rota = useRoute()
const abas = [
  { nome: 'Materiais', destino: '/materiais', icone: BookOpen },
  { nome: 'Questões', destino: '/questoes', icone: GraduationCap },
  { nome: 'Gráficos', destino: '/graficos', icone: ChartNoAxesColumn },
]

onMounted(async () => {
  if (!estado.value && !erro.value && !carregando.value) await atualizar()
})

async function atualizar() {
  await carregar()
  if (perfil.value?.papel === 'admin' && estado.value?.onboarding.tem_prova === false && rota.path !== '/admin/onboarding') {
    await navigateTo('/admin/onboarding', { replace: true })
  }
}
</script>

<template>
  <div class="min-h-dvh">
    <a href="#conteudo" class="sr-only z-30 rounded-md bg-card p-3 text-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2">
      Ir para o conteúdo
    </a>
    <header class="border-b bg-card pt-[env(safe-area-inset-top)]">
      <div class="mx-auto flex h-18 max-w-4xl items-center justify-between gap-3 px-4 sm:px-8">
        <NuxtLink to="/questoes" class="flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold sm:text-base">
          <GraduationCap aria-hidden="true" class="size-6 text-primary" />
          Estudos da Julia
        </NuxtLink>
        <div class="flex items-center gap-1">
          <Button v-if="perfil?.papel === 'admin'" as-child variant="ghost" size="icon" class="size-11">
            <NuxtLink to="/admin" aria-label="Administração"><Shield aria-hidden="true" class="size-5" /></NuxtLink>
          </Button>
          <Button
            variant="ghost" size="icon" class="size-11"
            :aria-label="escuro ? 'Ativar tema claro' : 'Ativar tema escuro'"
            @click="$alternarTema()"
          >
            <Sun v-if="escuro" aria-hidden="true" class="size-5" />
            <Moon v-else aria-hidden="true" class="size-5" />
          </Button>
          <Button variant="ghost" size="icon" class="size-11" aria-label="Sair" :disabled="saindo" @click="sair">
            <LogOut aria-hidden="true" class="size-5" />
          </Button>
        </div>
      </div>
    </header>

    <main id="conteudo" tabindex="-1" class="mx-auto max-w-4xl px-4 pt-8 pb-[calc(--spacing(28)+env(safe-area-inset-bottom))] sm:px-8 sm:pt-12">
      <p v-if="erroAoSair" role="alert" class="mb-4 text-sm text-destructive">Não foi possível sair. Tente novamente.</p>
      <EstadoVazio v-if="carregando || (!estado && !erro)" titulo="Carregando seus estudos…" />
      <EstadoVazio
        v-else-if="erro"
        :titulo="erro === 'acesso' ? 'Acesso não liberado' : 'Não foi possível carregar seus estudos'"
      >
        <Button variant="outline" class="min-h-11" @click="atualizar">Tentar novamente</Button>
      </EstadoVazio>
      <div v-show="estado && !carregando && !erro">
        <slot />
      </div>
    </main>

    <nav aria-label="Abas de estudo" class="fixed inset-x-0 bottom-0 z-10 border-t bg-card pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <div class="mx-auto grid max-w-lg grid-cols-3 gap-1 px-3 py-2">
        <NuxtLink
          v-for="aba in abas" :key="aba.destino" :to="aba.destino"
          class="grid min-h-13 justify-items-center content-center gap-1 rounded-lg px-2 text-xs font-medium hover:bg-muted"
          :class="rota.path.startsWith(aba.destino) ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'"
          :aria-current="rota.path.startsWith(aba.destino) ? 'page' : undefined"
        >
          <component :is="aba.icone" aria-hidden="true" class="size-5" />
          {{ aba.nome }}
        </NuxtLink>
      </div>
    </nav>
  </div>
</template>
