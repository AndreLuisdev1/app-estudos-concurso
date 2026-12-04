import { FakeAdapter } from '../../supabase/functions/_shared/provedores/fake.ts'
import type { Modelo } from '../../supabase/functions/_shared/provedores/provedores.ts'
import type { CasoGerador } from './avaliar.ts'

export const modelosFicticios: Modelo[] = ['principal', 'reserva'].map(id => ({ id, modelo: id, provedor: 'ficticio', familia: id }))

const fontes = [
  { assunto: 'Chaves de salas', termo: 'secretaria', texto: 'As chaves das salas da estação são guardadas na secretaria.' },
  { assunto: 'Livros emprestados', termo: 'balcão', texto: 'A devolução dos livros da estação é feita no balcão de atendimento.' },
]

export const casosFicticios: CasoGerador[] = fontes.map(({ assunto, termo, texto }, indice) => ({
  id: `caso-${indice + 1}`, assunto, fonte: 'Guia fictício da estação',
  contexto: {
    formato: 'multipla_escolha', num_alternativas: 2,
    trechos: [{ id: indice + 1, material_id: 'guia-ficticio', pagina_inicio: indice + 1, pagina_fim: indice + 1, texto }],
    exemplos_base: [{ enunciado: `Qual setor atende pedidos sobre ${assunto.toLowerCase()}?`, gabarito: 'A', alternativas: [{ letra: 'A', texto: termo }, { letra: 'B', texto: 'Pátio' }] }],
    exemplos_oficiais: [{ enunciado: 'Assinale o local de atendimento descrito no texto.', gabarito: 'A', alternativas: [{ letra: 'A', texto: termo }, { letra: 'B', texto: 'Pátio' }] }],
  },
}))

function resposta(indice: number, citacao: string) {
  const { assunto, termo, texto } = fontes[indice]!
  return {
    status: 'ok',
    questao: {
      enunciado: `Conforme o guia da estação, qual local é indicado para tratar de ${assunto.toLowerCase()}?`,
      alternativas: [{ letra: 'A', texto: termo }, { letra: 'B', texto: 'Pátio' }],
      gabarito: 'A', justificativa: texto,
      por_que_as_outras_estao_erradas: [{ letra: 'B', motivo: 'O guia indica outro local.' }],
    },
    citacoes: [{ trecho_id: indice + 1, citacao, sustenta: 'A' }],
  }
}

export const paginasFicticias = [{ id: 'pagina-1', referencia: 'Atenção à devolução de livros.', imagem: new Uint8Array() }]

export function provedoresFicticios() {
  const provedores = new FakeAdapter()
  provedores.json.push(
    resposta(0, fontes[0]!.texto), resposta(0, 'A fonte indica o pátio para guardar as chaves.'),
    resposta(1, fontes[1]!.texto), { status: 'recusa', motivo_recusa: 'Não foi possível formular a questão.' },
  )
  provedores.ocr.push(paginasFicticias[0]!.referencia, 'Atencao a devolucao de livros.')
  return provedores
}
