export interface AssuntoAdmin {
  id: string
  codigo: string
  nome: string
}

export interface EstoqueAdmin {
  assunto_id: string | null
  codigo: string | null
  nome: string | null
  aprovadas: number
  pendentes: number
}

export interface DesempenhoAdmin {
  assunto_id: string
  nome: string
  total: number
  acertos: number
}

export interface MaterialAdmin {
  id: string
  titulo: string
  tipo: string
  status: string
  estilo_referencia: boolean
  gabarito_oficial: Record<string, string> | null
  storage_path: string | null
}

export interface AlternativaAdmin {
  letra: string
  texto: string
}

export interface CitacaoAdmin {
  material_id: string | null
  trecho_id: number | null
  pagina: number | null
  citacao: string
}

export interface QuestaoAdmin {
  id: string
  origem: 'gerada' | 'oficial'
  status: 'em_revisao' | 'aprovada' | 'contestada' | 'retirada'
  enunciado: string
  alternativas: AlternativaAdmin[]
  assunto_id: string | null
  gabarito: string
  justificativa: string
  lote_importacao: string | null
  lote_id: string | null
  material_id: string | null
  numero_original: number | null
  questao_citacoes: CitacaoAdmin[]
}
