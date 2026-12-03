import { z } from 'npm:zod@4.6.7'
import gerador from './gerador.schema.json' with { type: 'json' }
import respondedor from './respondedor.schema.json' with { type: 'json' }
import auditor from './auditor.schema.json' with { type: 'json' }
import estruturacao from './estruturacao.schema.json' with { type: 'json' }

export const esquemas = { gerador, respondedor, auditor, estruturacao }
export type EtapaJson = keyof typeof esquemas
const validadores = Object.fromEntries(
  Object.entries(esquemas).map(([etapa, esquema]) => [
    etapa, z.fromJSONSchema(esquema as Parameters<typeof z.fromJSONSchema>[0]),
  ]),
) as Record<EtapaJson, z.ZodType>

export function validarSaida(etapa: EtapaJson, dados: unknown): unknown {
  return validadores[etapa].parse(dados)
}
