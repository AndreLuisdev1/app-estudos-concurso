interface ContextoOnboarding {
  folhas: number
  materiais_prontos: number
  estoque_gerado: number
}

interface ContextoDia {
  restantes_novas: number
}

export function estadoQuestao(onboarding: ContextoOnboarding, dia: ContextoDia) {
  if (onboarding.folhas === 0) return 'sem_edital'
  if (onboarding.materiais_prontos === 0) return 'sem_material'
  if (dia.restantes_novas === 0) return 'limite'
  if (onboarding.estoque_gerado === 0) return 'precarga'

  return 'disponiveis'
}
