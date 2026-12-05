const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 })

export function taxaPercentual(taxa: number | null) {
  return taxa === null ? 'Sem respostas' : percentual.format(taxa)
}

export function dataPeriodo(periodo: string) {
  return periodo.split('-').reverse().join('/')
}

export function dataConquista(instante: string, fuso: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, dateStyle: 'short' }).format(new Date(instante))
}
