import { describe, expect, it } from 'vitest'
import { estadoQuestao } from '../../app/lib/estado-questoes'

const onboarding = {
  folhas: 1,
  materiais_prontos: 1,
  estoque_gerado: 3,
  deficit_estoque: 7,
}
const dia = { restantes_novas: 1, limite_novas: 20 }

describe('estado das questões', () => {
  it('prioriza a falta de edital e de material pronto', () => {
    expect(estadoQuestao({ ...onboarding, folhas: 0 }, dia)).toBe('sem_edital')
    expect(estadoQuestao({ ...onboarding, materiais_prontos: 0 }, dia)).toBe('sem_material')
  })

  it('usa o limite diário informado pelo banco', () => {
    expect(estadoQuestao(onboarding, { ...dia, restantes_novas: 0 })).toBe('limite')
  })

  it('distingue a pré-carga do estado com questões', () => {
    expect(estadoQuestao({ ...onboarding, estoque_gerado: 0 }, dia)).toBe('precarga')
    expect(estadoQuestao(onboarding, dia)).toBe('disponiveis')
  })
})
