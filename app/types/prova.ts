export interface DadosProva {
  nome: string
  orgao: string | null
  banca: string | null
  cargo: string | null
  edital_ref: string | null
  data_prova: string | null
  formato: 'multipla_escolha' | 'certo_errado'
  num_alternativas: number
  questoes_na_prova: number | null
  meta_questoes_dia: number
  limite_novas_dia: number
  estilo_banca: string
}
