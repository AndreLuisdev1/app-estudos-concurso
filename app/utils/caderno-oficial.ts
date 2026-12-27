export const camposCadernoOficial = 'origem,material_id,numero_original,questao_citacoes(id,citacao,pagina,material_id,verificada,materiais(titulo,storage_path))'

export interface QuestaoComCaderno {
  origem: string
  material_id: string | null
  numero_original: number | null
  questao_citacoes: {
    id: number
    citacao: string
    pagina: number | null
    material_id: string | null
    verificada: boolean
    materiais: { titulo: string, storage_path: string | null } | null
  }[]
}

export function paginaDoCaderno(questao: QuestaoComCaderno) {
  if (questao.origem !== 'oficial' || !questao.material_id || !questao.numero_original) return null
  const fonte = questao.questao_citacoes.find(citacao =>
    citacao.verificada && citacao.material_id === questao.material_id && citacao.pagina && citacao.materiais?.storage_path,
  )
  if (!fonte?.pagina || !fonte.materiais?.storage_path) return null
  return { pagina: fonte.pagina, caminho: fonte.materiais.storage_path, numero: questao.numero_original }
}
