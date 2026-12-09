<script setup lang="ts">
import { GraduationCap, Mail } from '@lucide/vue'
import { Button } from '~/components/ui/button'
import { Card } from '~/components/ui/card'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'

definePageMeta({ layout: false })
useHead({ title: 'Entrar · Estudos da Julia' })

const { $supabase } = useNuxtApp()
const { acesso, verificar } = useAcesso()
const { sair, saindo, erroAoSair } = useSair()
const email = ref('')
const enviando = ref(false)
const enviado = ref(false)
const mensagem = ref('')
const rota = useRoute()

onMounted(() => {
  const fragmento = new URLSearchParams(window.location.hash.slice(1))
  if (rota.query.code || rota.query.error || fragmento.has('error')) {
    mensagem.value = 'O link não é mais válido neste navegador. Solicite outro link.'
  }
})

async function enviarLink() {
  if (!$supabase || enviando.value) return
  mensagem.value = ''
  enviando.value = true
  const { error } = await $supabase.auth.signInWithOtp({
    email: email.value.trim(),
    options: { shouldCreateUser: false, emailRedirectTo: new URL('/login', window.location.origin).href },
  })
  enviando.value = false

  if (error?.code === 'over_email_send_rate_limit' || error?.status === 429) {
    mensagem.value = 'Aguarde um minuto antes de solicitar outro link.'
    return
  }
  if (error && error.code !== 'otp_disabled' && error.code !== 'signup_disabled' && error.code !== 'user_not_found') {
    mensagem.value = 'Não foi possível enviar o link. Tente novamente.'
    return
  }
  enviado.value = true
}

async function tentarNovamente() {
  acesso.value = await verificar()
  if (acesso.value.tipo === 'autorizado') await navigateTo('/questoes', { replace: true })
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center px-4 pt-[max(--spacing(8),env(safe-area-inset-top))] pb-[max(--spacing(8),env(safe-area-inset-bottom))] sm:px-6">
    <Card class="w-full max-w-md gap-7 rounded-2xl p-6 sm:p-9">
      <div class="flex items-center gap-2 font-medium text-primary">
        <GraduationCap aria-hidden="true" class="size-6" />
        Estudos da Julia
      </div>

      <template v-if="acesso.tipo === 'sem_perfil'">
        <div class="space-y-2">
          <h1 class="text-3xl leading-tight font-semibold tracking-tight">Acesso não liberado</h1>
          <p class="text-sm leading-relaxed text-muted-foreground">Seu e-mail foi confirmado. Peça ao André para liberar seu perfil.</p>
        </div>
        <Button variant="outline" class="min-h-11" :disabled="saindo" @click="sair">Sair</Button>
        <p v-if="erroAoSair" role="alert" class="text-sm text-destructive">Não foi possível sair. Tente novamente.</p>
      </template>

      <template v-else>
        <div class="space-y-2">
          <h1 class="text-3xl leading-tight font-semibold tracking-tight">Entre para estudar</h1>
          <p class="text-sm leading-relaxed text-muted-foreground">Use seu e-mail cadastrado para receber um link de acesso.</p>
        </div>
        <p v-if="acesso.tipo === 'sem_configuracao'" role="status" class="text-sm text-muted-foreground">
          O acesso ainda está sendo configurado.
        </p>
        <template v-else-if="acesso.tipo === 'erro'">
          <p role="alert" class="text-sm text-destructive">Não foi possível verificar seu acesso.</p>
          <Button variant="outline" class="min-h-11" @click="tentarNovamente">Tentar novamente</Button>
        </template>
        <form v-else class="space-y-4" @submit.prevent="enviarLink">
          <div class="space-y-2">
            <Label for="email">E-mail</Label>
            <Input id="email" v-model="email" class="h-11" type="email" autocomplete="email" required />
          </div>
          <p v-if="mensagem" role="alert" class="text-sm text-destructive">{{ mensagem }}</p>
          <p v-if="enviado" role="status" class="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
            Se o e-mail estiver cadastrado, o link chegará em instantes. Abra-o neste mesmo navegador.
          </p>
          <Button type="submit" class="min-h-11 w-full" :disabled="enviando">
            <Mail aria-hidden="true" />
            {{ enviando ? 'Enviando…' : enviado ? 'Enviar outro link' : 'Enviar link de acesso' }}
          </Button>
        </form>
      </template>
    </Card>
  </main>
</template>
