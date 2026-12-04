export const lembretesEstudo = {
  comece_hoje: 'Comece com uma questão quando houver conteúdo disponível.',
  meta_pendente: 'Ainda dá tempo de cumprir sua meta de hoje.',
  faca_treino: 'Você pode continuar estudando no Treino.',
  meta_cumprida: 'Meta de hoje cumprida!',
}

export function progressoEstudo(atual: number, meta: number) {
  const maximo = Math.max(1, meta)
  return { maximo, valor: Math.min(atual, maximo) }
}
