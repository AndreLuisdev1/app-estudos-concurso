import { createHash, timingSafeEqual } from 'node:crypto'
import { fatiarMaterial, type TrechoMaterial } from '../_shared/fatiamento.ts'
import type { PaginaTexto } from '../_shared/citacoes.ts'
import { ErroDeCota, ErroDeProvedor, type Modelo, type ProvedoresIngestao, type Resultado } from '../_shared/provedores/ingestao.ts'

const etapas = ['ocr_pendente', 'fatiamento_pendente', 'embeddings_pendentes'] as const
export type StatusIngestao = typeof etapas[number]
type EtapaIA = 'ocr' | 'embedding'
export interface Material {
  id: string
  tipo: string
  status: StatusIngestao
  tentativas: number
  bloqueado_ate: string
}
type Trecho = { id: number | string; texto: string; tokens_aprox: number | null }
type Vetor = { id: Trecho['id']; embedding: string }
export interface Registro {
  modelo: string
  etapa: EtapaIA
  material: string
  estimados: number
  entrada: number
  saida: number
  latencia: number
  status: number | null
  sucesso: boolean
  erro?: string
  bloquearAte?: string
}

export interface BancoIngestao {
  reivindicar(status: StatusIngestao): Promise<Material | null>
  liberar(material: Material, ate: string | null, tentativas: number): Promise<void>
  listarOcr(material: Material, limite: number): Promise<number[]>
  baixarImagem(caminho: string): Promise<Uint8Array>
  salvarOcr(material: Material, pagina: number, texto: string): Promise<void>
  apagarImagem(caminho: string): Promise<void>
  listarPaginas(material: Material): Promise<PaginaTexto[]>
  salvarTrechos(material: Material, trechos: TrechoMaterial[]): Promise<void>
  listarTrechos(material: Material, limite: number): Promise<Trecho[]>
  salvarVetores(material: Material, modelo: string, vetores: Vetor[]): Promise<void>
  marcarErro(material: Material, codigo: string): Promise<void>
  escolherModelo(etapa: EtapaIA, tokens: number): Promise<Modelo | null>
  reservarCota(modelo: string, tokens: number): Promise<boolean>
  registrarExecucao(registro: Registro): Promise<void>
}

export interface Dependencias {
  banco: BancoIngestao
  provedores: ProvedoresIngestao
  agora?: () => number
}

class ErroDeMaterial extends Error {}
const atrasoDoCron = 120_000
const estimativaOcr = 8192

async function processar({ banco, provedores, agora = Date.now }: Dependencias, trabalho: AbortSignal) {
  let processados = 0

  async function chamar<T>(
    material: Material,
    etapa: EtapaIA,
    modelo: Modelo,
    estimados: number,
    executar: (sinal: AbortSignal) => Promise<Resultado<T>>,
  ): Promise<T> {
    trabalho.throwIfAborted()
    if (!await banco.reservarCota(modelo.id, estimados)) throw new ErroDeCota(new Date(agora() + atrasoDoCron))
    const inicio = agora()
    const sinal = AbortSignal.any([trabalho, AbortSignal.timeout(60_000)])
    let resultado: Resultado<T>
    try {
      resultado = await executar(sinal)
    }
    catch (falha) {
      const cota = falha instanceof ErroDeCota
      const erro = falha instanceof ErroDeProvedor ? falha : new ErroDeProvedor(
        sinal.aborted ? 'tempo_do_provedor' : 'falha_do_provedor', null, true,
      )
      await banco.registrarExecucao({
        modelo: modelo.id, etapa, material: material.id, estimados, entrada: estimados, saida: 0,
        latencia: agora() - inicio, status: cota ? 429 : erro.status, sucesso: false,
        erro: cota ? 'cota' : erro.codigo, bloquearAte: cota ? falha.tentarDepoisEm.toISOString() : undefined,
      })
      throw cota ? falha : erro
    }
    await banco.registrarExecucao({
      modelo: modelo.id, etapa, material: material.id, estimados, entrada: resultado.entrada ?? estimados,
      saida: resultado.saida ?? 0, latencia: agora() - inicio, status: resultado.status, sucesso: true,
    })
    return resultado.dados
  }

  async function executarEtapa(material: Material) {
    if (material.status === 'ocr_pendente') {
      const paginas = await banco.listarOcr(material, 8)
      if (!paginas.length) throw new ErroDeMaterial('ocr_sem_paginas')
      for (const pagina of paginas) {
        trabalho.throwIfAborted()
        const modelo = await banco.escolherModelo('ocr', estimativaOcr)
        if (!modelo) throw new ErroDeCota(new Date(agora() + atrasoDoCron))
        const caminho = `${material.id}/${pagina}.jpg`
        const imagem = await banco.baixarImagem(caminho)
        const texto = await chamar(material, 'ocr', modelo, estimativaOcr, async (sinal) => {
          const resultado = await provedores.transcrever(modelo, imagem, sinal)
          const dados = resultado.dados.replaceAll('\0', '').trim()
          if (!dados) throw new ErroDeProvedor('ocr_sem_texto', resultado.status)
          return { ...resultado, dados }
        })
        trabalho.throwIfAborted()
        await banco.salvarOcr(material, pagina, texto)
        try {
          await banco.apagarImagem(caminho)
        }
        catch {
          // A exclusão manual do material também remove as imagens temporárias.
          console.warn('ingestao: limpeza_ocr_pendente', material.id, pagina)
        }
      }
      return
    }

    if (material.status === 'fatiamento_pendente') {
      const paginas = await banco.listarPaginas(material)
      trabalho.throwIfAborted()
      const trechos = fatiarMaterial(paginas, material.tipo)
      if (!trechos.length) throw new ErroDeMaterial('material_sem_texto')
      await banco.salvarTrechos(material, trechos)
      return
    }

    const trechos = await banco.listarTrechos(material, 50)
    const estimados = trechos.reduce((total, trecho) => total + Math.max(
      trecho.tokens_aprox ?? 0, new TextEncoder().encode(trecho.texto).length,
    ), 0)
    const modelo = await banco.escolherModelo('embedding', estimados)
    if (!modelo) throw new ErroDeCota(new Date(agora() + atrasoDoCron))
    if (!trechos.length) {
      await banco.salvarVetores(material, modelo.id, [])
      return
    }
    const vetores = await chamar(material, 'embedding', modelo, estimados, async (sinal) => {
      const resultado = await provedores.embutir(modelo, trechos.map(({ texto }) => texto), sinal)
      if (resultado.dados.length !== trechos.length || resultado.dados.some(vetor =>
        vetor.length !== 1024 || vetor.some(numero => !Number.isFinite(numero) || Math.abs(numero) > 65504),
      )) throw new ErroDeProvedor('vetores_invalidos', resultado.status)
      return resultado
    })
    trabalho.throwIfAborted()
    await banco.salvarVetores(material, modelo.id, trechos.map(({ id }, i) => ({ id, embedding: JSON.stringify(vetores[i]) })))
  }

  for (const etapa of etapas) {
    if (trabalho.aborted) break
    const material = await banco.reivindicar(etapa)
    if (!material) continue
    try {
      await executarEtapa(material)
      await banco.liberar(material, null, 0)
      processados++
    }
    catch (falha) {
      if (falha instanceof ErroDeCota) {
        await banco.liberar(material, falha.tentarDepoisEm.toISOString(), material.tentativas - 1)
      }
      else if (trabalho.aborted) {
        await banco.liberar(material, null, material.tentativas - 1)
      }
      else if (falha instanceof ErroDeMaterial || (falha instanceof ErroDeProvedor && !falha.transitorio) || material.tentativas >= 20) {
        const codigo = falha instanceof ErroDeMaterial || falha instanceof ErroDeProvedor ? falha.message : 'falha_na_ingestao'
        await banco.marcarErro(material, codigo)
      }
      else {
        await banco.liberar(material, new Date(agora() + atrasoDoCron).toISOString(), material.tentativas)
      }
    }
  }
  return processados
}

export function criarHandler(segredo: string | undefined, criarDependencias: (sinal: AbortSignal) => Dependencias) {
  const esperado = segredo ? createHash('sha256').update(segredo).digest() : null
  return async (pedido: Request) => {
    const cabecalho = pedido.headers.get('x-cron-secret')
    if (!cabecalho || !esperado || !timingSafeEqual(esperado, createHash('sha256').update(cabecalho).digest())) {
      return Response.json({ erro: 'Acesso negado.' }, { status: 401 })
    }
    if (pedido.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })

    const total = AbortSignal.timeout(110_000)
    const trabalho = AbortSignal.any([pedido.signal, AbortSignal.timeout(105_000)])
    try {
      return Response.json({ etapas_processadas: await processar(criarDependencias(total), trabalho) })
    }
    catch {
      console.error('ingestao: falha_interna')
      return Response.json({ erro: 'Não foi possível concluir a ingestão.' }, { status: 500 })
    }
  }
}
