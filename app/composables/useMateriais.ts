import { extrairPaginas } from '~/lib/extracao-pdf'
import { hashPdf, type DadosMaterial, type Material } from '~/lib/material'
import { comPdf, renderizarJpeg } from '~/utils/pdf'

const camposMaterial = 'id,prova_id,tipo,titulo,autores,edicao,ano,descricao,banca,estilo_referencia,gabarito_oficial,status,erro,storage_path,tamanho_bytes,total_paginas,materiais_assuntos(assunto_id)'

export class ErroMaterial extends Error {}

async function comBloqueioMaterial(id: string, operar: () => Promise<void>) {
  if (!navigator.locks) return operar()
  return navigator.locks.request(`ingestao:${id}`, { ifAvailable: true }, async (bloqueio) => {
    if (!bloqueio) throw new ErroMaterial('Este material está sendo processado em outra aba. Tente novamente.')
    await operar()
  })
}

export function useMateriais() {
  const { $supabase } = useNuxtApp()
  const { perfil } = useAcesso()

  function cliente() {
    if (!$supabase || !perfil.value) throw new ErroMaterial('Seu acesso precisa ser confirmado.')
    return $supabase
  }

  async function listar(prova: string) {
    const { data, error } = await cliente().from('materiais')
      .select(camposMaterial).eq('prova_id', prova).order('titulo').returns<Material[]>()
    if (error) throw new ErroMaterial('Não foi possível carregar os materiais.')
    return data
  }

  async function ler(prova: string, id: string) {
    const { data, error } = await cliente().from('materiais')
      .select(camposMaterial).eq('prova_id', prova).eq('id', id).maybeSingle<Material>()
    if (error) throw new ErroMaterial('Não foi possível carregar este material.')
    return data
  }

  async function listarAssuntos(prova: string) {
    const { data, error } = await cliente().from('assuntos')
      .select('id,codigo,nome').eq('prova_id', prova).eq('ativo', true).order('codigo')
    if (error) throw new ErroMaterial('Não foi possível carregar os assuntos.')
    return data
  }

  async function vincularAssuntos(prova: string, material: string, assuntos: string[]) {
    const tabela = cliente().from('materiais_assuntos')
    const { data, error } = await tabela.select('assunto_id').eq('material_id', material).eq('prova_id', prova)
    if (error) throw new ErroMaterial('Confira os assuntos vinculados e tente salvar novamente.')

    const atuais = new Set(data.map(linha => linha.assunto_id))
    const novos = assuntos.filter(assunto => !atuais.has(assunto))
    if (novos.length) {
      const resultado = await tabela.upsert(novos.map(assunto => ({
        prova_id: prova, material_id: material, assunto_id: assunto,
      })), { onConflict: 'material_id,assunto_id', ignoreDuplicates: true })
      if (resultado.error) throw new ErroMaterial('Os dados foram salvos. Tente salvar a seleção de assuntos novamente.')
    }

    const removidos = data.map(linha => linha.assunto_id).filter(assunto => !assuntos.includes(assunto))
    if (removidos.length) {
      const resultado = await tabela.delete().eq('prova_id', prova).eq('material_id', material).in('assunto_id', removidos)
      if (resultado.error) throw new ErroMaterial('Os dados foram salvos. Tente salvar a seleção de assuntos novamente.')
    }
  }

  async function enviar(prova: string, dados: DadosMaterial, arquivo: File, assuntos: string[], rascunho?: string) {
    const supabase = cliente()
    const autor = perfil.value!.id
    const tabela = supabase.from('materiais')
    const bucket = supabase.storage.from('materiais')
    const bytes = await arquivo.arrayBuffer()
    const sha256 = await hashPdf(bytes)

    const porHash = () => tabela.select('id,storage_path').eq('prova_id', prova).eq('sha256', sha256)
      .maybeSingle<{ id: string, storage_path: string | null }>()
    let { data: material, error } = await porHash()
    if (error) throw new ErroMaterial('Não foi possível conferir se este PDF já existe.')
    if (rascunho && rascunho !== material?.id) throw new ErroMaterial('Selecione o mesmo PDF usado neste cadastro.')
    if (material?.storage_path) throw new ErroMaterial('Este PDF já foi cadastrado nesta prova.')
    let novoCadastro = false

    if (!material) {
      const totalPaginas = await contarPaginas(bytes)
      const resposta = await tabela.insert({
        ...dados, prova_id: prova, criado_por: autor, sha256,
        total_paginas: totalPaginas, tamanho_bytes: arquivo.size,
      }).select('id,storage_path').single<{ id: string, storage_path: string | null }>()

      if (resposta.error?.code === '23505') {
        ({ data: material, error } = await porHash())
        if (material?.storage_path) throw new ErroMaterial('Este PDF já foi cadastrado nesta prova.')
      }
      else {
        material = resposta.data
        error = resposta.error
        novoCadastro = !error
      }
      if (error || !material) throw new ErroMaterial('Não foi possível criar o cadastro do material.')
    }

    const id = material.id
    const caminho = `${prova}/${id}.pdf`
    if (rascunho) await editar(prova, id, dados, assuntos)
    else if (novoCadastro) await vincularAssuntos(prova, id, assuntos)
    const upload = await bucket.upload(caminho, arquivo, { contentType: 'application/pdf', upsert: false })
    if (upload.error && (await bucket.exists(caminho)).data !== true) {
      throw new ErroMaterial('O PDF não foi enviado. Selecione o mesmo arquivo para tentar novamente.')
    }
    const registro = await tabela.update({ storage_path: caminho })
      .eq('id', id).eq('prova_id', prova).is('storage_path', null).select('id').maybeSingle()
    if (registro.error) throw new ErroMaterial('O PDF chegou ao armazenamento. Repita o envio para concluir o vínculo.')
    if (!registro.data) {
      const atual = await ler(prova, id)
      if (!atual) {
        await bucket.remove([caminho])
        throw new ErroMaterial('O cadastro foi removido durante o envio. Adicione o PDF novamente.')
      }
      if (atual.storage_path !== caminho) throw new ErroMaterial('Não foi possível vincular o PDF ao cadastro.')
    }
    return id
  }

  async function editar(prova: string, id: string, dados: DadosMaterial, assuntos: string[]) {
    const { error, data } = await cliente().from('materiais').update(dados)
      .eq('id', id).eq('prova_id', prova).select('id').maybeSingle()
    if (error || !data) throw new ErroMaterial('Não foi possível salvar os dados do material.')
    await vincularAssuntos(prova, id, assuntos)
  }

  async function excluir(material: Material) {
    const supabase = cliente()
    const imagens = supabase.storage.from('ocr-temp')
    while (true) {
      const { data, error } = await imagens.list(material.id, { limit: 100 })
      if (error) throw new ErroMaterial('Não foi possível listar as imagens de OCR. Tente novamente.')
      if (!data.length) break
      const remocao = await imagens.remove(data.map(imagem => `${material.id}/${imagem.name}`))
      if (remocao.error || remocao.data.length !== data.length) {
        throw new ErroMaterial('Não foi possível excluir as imagens de OCR. Tente novamente.')
      }
    }
    const caminho = material.storage_path ?? `${material.prova_id}/${material.id}.pdf`
    const arquivo = await supabase.storage.from('materiais').remove([caminho])
    if (arquivo.error) throw new ErroMaterial('Não foi possível excluir o PDF. Tente novamente.')
    const linha = supabase.from('materiais').delete().eq('id', material.id).eq('prova_id', material.prova_id)
    const resultado = await (material.storage_path ? linha.eq('storage_path', caminho) : linha.is('storage_path', null))
      .select('id').maybeSingle()
    if (resultado.error || !resultado.data) {
      throw new ErroMaterial('Não foi possível concluir a exclusão do cadastro. Atualize a lista e tente novamente.')
    }
  }

  async function reprocessar(material: Material) {
    const { error } = await cliente().rpc('reprocessar_material', { p_material: material.id, p_desde: 'extracao' })
    if (error) throw new ErroMaterial('Não foi possível solicitar o reprocessamento.')
  }

  async function linkPdf(caminho: string) {
    const { data, error } = await cliente().storage.from('materiais').createSignedUrl(caminho, 300)
    if (error) throw new ErroMaterial('Não foi possível abrir o PDF. Tente novamente.')
    return data.signedUrl
  }

  async function extrair(material: Material, progresso: (salvas: number, total: number) => void, sinal: AbortSignal) {
    const supabase = cliente()

    async function processar() {
      sinal.throwIfAborted()
      const atual = await ler(material.prova_id, material.id)
      if (!atual?.storage_path || !['enviado', 'extraindo'].includes(atual.status)) {
        throw new ErroMaterial('Este material não está aguardando extração. Confira o estado atualizado.')
      }
      const { data: arquivo, error } = await supabase.storage.from('materiais')
        .download(atual.storage_path, {}, { signal: sinal })
      if (error) throw new ErroMaterial('Não foi possível baixar o PDF. Tente retomar a extração.')

      await comPdf(await arquivo.arrayBuffer(), async (pdf) => {
        const salvas = new Set<number>()
        // A Data API limita o número de linhas por resposta; a chave é única por material.
        const limite = 500
        for (let ultima = 0; ultima < pdf.numPages;) {
          const consulta = await supabase.from('paginas_material').select('pagina').eq('material_id', atual.id)
            .gt('pagina', ultima).lte('pagina', pdf.numPages).order('pagina').limit(limite)
            .abortSignal(sinal).returns<{ pagina: number }[]>()
          if (consulta.error) throw new ErroMaterial('Não foi possível consultar as páginas já salvas.')
          for (const { pagina } of consulta.data) salvas.add(pagina)
          const fim = consulta.data.at(-1)
          if (!fim) break
          ultima = fim.pagina
        }

        await extrairPaginas(pdf, salvas, {
          progresso,
          async enviarImagem(pagina) {
            const jpeg = await renderizarJpeg(pagina, sinal)
            sinal.throwIfAborted()
            const { error } = await supabase.storage.from('ocr-temp')
              .upload(`${atual.id}/${pagina.pageNumber}.jpg`, jpeg, { contentType: 'image/jpeg', upsert: true })
            if (error) throw new ErroMaterial(`Não foi possível enviar a imagem da página ${pagina.pageNumber}. Tente retomar a extração.`)
          },
          async salvar(paginas, total) {
            const { error } = await supabase.rpc('salvar_paginas', {
              p_material: atual.id, p_paginas: paginas, p_total_paginas: total,
            }).abortSignal(sinal)
            if (error) throw new ErroMaterial('Não foi possível salvar o bloco de páginas. Tente retomar a extração.')
          },
        }, sinal)
      })

      sinal.throwIfAborted()
      const conclusao = await supabase.rpc('finalizar_extracao', { p_material: atual.id }).abortSignal(sinal)
      if (conclusao.error) throw new ErroMaterial('As páginas foram salvas. Retome a extração para tentar concluir.')
    }

    return comBloqueioMaterial(material.id, processar)
  }

  return {
    listar, ler, listarAssuntos, enviar, editar, linkPdf, extrair,
    excluir: (material: Material) => comBloqueioMaterial(material.id, () => excluir(material)),
    reprocessar: (material: Material) => comBloqueioMaterial(material.id, () => reprocessar(material)),
  }
}

async function contarPaginas(bytes: ArrayBuffer) {
  try {
    return await comPdf(bytes, pdf => pdf.numPages)
  }
  catch {
    throw new ErroMaterial('Não foi possível ler as páginas. Confira se o PDF abre e não pede senha.')
  }
}
