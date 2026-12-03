import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import type { PaginaTexto } from '../_shared/citacoes.ts'
import type { Modelo } from '../_shared/provedores/ingestao.ts'
import type { BancoIngestao, Material, StatusIngestao } from './handler.ts'

const mensagens: Record<string, string> = {
  ocr_sem_paginas: 'Nenhuma página pendente foi encontrada para o OCR.',
  material_sem_texto: 'O PDF não contém texto suficiente para gerar trechos.',
  ocr_sem_texto: 'O OCR não encontrou texto na página.',
  ocr_resposta_invalida: 'O OCR não devolveu a transcrição completa da página.',
  vetores_invalidos: 'O provedor de embeddings devolveu vetores incompatíveis.',
  embeddings_resposta_invalida: 'O provedor de embeddings não devolveu todos os vetores esperados.',
}

function conferir<T>({ data, error }: { data: T; error: unknown }, operacao: string): NonNullable<T> {
  if (error) throw new Error(operacao)
  return data!
}

export function criarBanco(url: string, chave: string, sinal: AbortSignal): BancoIngestao {
  const banco = createClient(url, chave, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (entrada, opcoes) => fetch(entrada, { ...opcoes, signal: sinal }) },
  })
  const imagens = banco.storage.from('ocr-temp')

  async function conferirReserva(material: Material) {
    const reserva = conferir(await banco.from('materiais').select('id').eq('id', material.id)
      .eq('status', material.status).eq('bloqueado_ate', material.bloqueado_ate).maybeSingle(), 'conferir_lease')
    if (!reserva) throw new Error('lease_expirado')
  }

  return {
    async reivindicar(status: StatusIngestao) {
      return conferir(await banco.rpc('reivindicar_material', {
        p_status: status, p_lease_segundos: 170,
      }).maybeSingle<Material>(), 'reivindicar_material') ?? null
    },
    async liberar(material, ate, tentativas) {
      conferir(await banco.from('materiais').update({ bloqueado_ate: ate, tentativas })
        .eq('id', material.id).eq('status', material.status).eq('bloqueado_ate', material.bloqueado_ate), 'liberar_material')
    },
    async listarOcr(material, limite) {
      return conferir(await banco.from('paginas_material').select('pagina').eq('material_id', material.id)
        .eq('precisa_ocr', true).order('pagina').limit(limite).returns<{ pagina: number }[]>(), 'listar_ocr')
        .map(({ pagina }) => pagina)
    },
    async baixarImagem(caminho) {
      const blob = conferir(await imagens.download(caminho), 'baixar_imagem')
      return new Uint8Array(await blob.arrayBuffer())
    },
    async salvarOcr(material, pagina, texto) {
      await conferirReserva(material)
      conferir(await banco.rpc('salvar_texto_ocr', {
        p_material: material.id, p_pagina: pagina, p_texto: texto,
      }), 'salvar_texto_ocr')
    },
    async apagarImagem(caminho) {
      conferir(await imagens.remove([caminho]), 'apagar_imagem')
    },
    async listarPaginas(material) {
      const paginas: PaginaTexto[] = []
      const limite = 500
      let ultima = 0
      do {
        const bloco = conferir(await banco.from('paginas_material').select('pagina,texto').eq('material_id', material.id)
          .gt('pagina', ultima).order('pagina').limit(limite).returns<PaginaTexto[]>(), 'listar_paginas')
        paginas.push(...bloco)
        if (bloco.length < limite) break
        ultima = bloco.at(-1)!.pagina
      } while (!sinal.aborted)
      sinal.throwIfAborted()
      return paginas
    },
    async salvarTrechos(material, trechos) {
      await conferirReserva(material)
      conferir(await banco.rpc('salvar_trechos', { p_material: material.id, p_trechos: trechos }), 'salvar_trechos')
    },
    async listarTrechos(material, limite) {
      return conferir(await banco.from('trechos').select('id,texto,tokens_aprox')
        .eq('material_id', material.id).is('embedding', null).order('ordem').limit(limite), 'listar_trechos')
    },
    async salvarVetores(material, modelo, vetores) {
      await conferirReserva(material)
      conferir(await banco.rpc('salvar_embeddings', {
        p_material: material.id, p_modelo: modelo, p_vetores: vetores,
      }), 'salvar_embeddings')
    },
    async marcarErro(material, codigo) {
      await conferirReserva(material)
      conferir(await banco.rpc('marcar_erro_material', {
        p_material: material.id, p_erro: mensagens[codigo] ?? 'Não foi possível processar este material. Tente reprocessá-lo.',
      }), 'marcar_erro_material')
    },
    async escolherModelo(etapa, tokens) {
      if (etapa === 'ocr') {
        return conferir(await banco.rpc('escolher_modelo', {
          p_etapa: etapa, p_tokens_estimados: tokens,
        }).maybeSingle<Modelo>(), 'escolher_modelo') ?? null
      }
      const configuracao = conferir(await banco.from('configuracoes').select('valor')
        .eq('chave', 'embedding_modelo_ativo').single<{ valor: string }>(), 'ler_modelo_embedding')
      return conferir(await banco.from('provedores_modelo').select('id,modelo,provedor').eq('id', configuracao.valor)
        .eq('ativo', true).eq('uso_producao_permitido', true).contains('papeis', ['embedding']).maybeSingle<Modelo>(),
      'ler_modelo_embedding') ?? null
    },
    async reservarCota(modelo, tokens) {
      return conferir(await banco.rpc('reservar_cota', {
        p_modelo: modelo, p_tokens_estimados: tokens,
      }), 'reservar_cota') === true
    },
    async registrarExecucao(registro) {
      conferir(await banco.rpc('registrar_execucao', {
        p_modelo: registro.modelo, p_etapa: registro.etapa, p_material: registro.material,
        p_tokens_estimados: registro.estimados, p_tokens_entrada: registro.entrada,
        p_tokens_saida: registro.saida, p_latencia_ms: registro.latencia, p_http_status: registro.status,
        p_sucesso: registro.sucesso, p_erro: registro.erro, p_bloquear_ate: registro.bloquearAte,
      }), 'registrar_execucao')
    },
  }
}
