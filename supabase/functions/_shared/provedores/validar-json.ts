import { ZodError } from 'npm:zod@4.6.7'
import { validarSaida } from '../esquemas/validar.ts'
import { ErroDeSaidaInvalida, type PedidoJson, type Resultado } from './provedores.ts'

const motivos: Record<string, string> = {
  invalid_type: 'campo obrigatório ausente ou com tipo incorreto',
  invalid_value: 'valor fora das opções permitidas',
  invalid_format: 'campo com formato incorreto',
  too_small: 'campo abaixo do mínimo',
  too_big: 'campo acima do máximo',
  unrecognized_keys: 'campos fora do esquema',
}

export function validarResultado(etapa: PedidoJson['etapa'], resultado: Resultado<unknown>) {
  try {
    const dados = typeof resultado.dados === 'string' ? JSON.parse(resultado.dados) : resultado.dados
    return { ...resultado, dados: validarSaida(etapa, dados) }
  }
  catch (falha) {
    if (!(falha instanceof ZodError)) throw new ErroDeSaidaInvalida(resultado)
    // Mensagens nativas podem mencionar chaves vindas do provedor. Use apenas motivos fixos.
    const problemas = [...new Set(falha.issues.map(({ code }) => motivos[code] ?? 'campo inválido'))]
    throw new ErroDeSaidaInvalida(resultado, `Corrija o JSON conforme o esquema. A validação encontrou ${problemas.join(', ')}.`)
  }
}
