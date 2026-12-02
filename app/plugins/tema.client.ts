export default defineNuxtPlugin(() => {
  const preferencia = window.matchMedia('(prefers-color-scheme: dark)')
  const salvo = localStorage.getItem('tema')
  const escolha = useState<boolean | null>('escolha-tema', () =>
    salvo === 'escuro' ? true : salvo === 'claro' ? false : null,
  )
  const escuro = useState('tema-escuro', () => escolha.value ?? preferencia.matches)

  function aplicar() {
    escuro.value = escolha.value ?? preferencia.matches
    document.documentElement.classList.toggle('dark', escuro.value)
    document.documentElement.style.colorScheme = escuro.value ? 'dark' : 'light'
  }

  watch(escolha, (valor) => {
    localStorage.setItem('tema', valor ? 'escuro' : 'claro')
    aplicar()
  })
  preferencia.addEventListener('change', aplicar)
  aplicar()

  return { provide: { alternarTema: () => { escolha.value = !escuro.value } } }
})
