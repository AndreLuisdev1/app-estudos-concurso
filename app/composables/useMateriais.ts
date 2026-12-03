import { hashPdf, type DadosMaterial, type Material } from '~/lib/material'

const camposMaterial = 'id,prova_id,tipo,titulo,autores,edicao,ano,descricao,banca,estilo_referencia,gabarito_oficial,status,erro,storage_path,tamanho_bytes,total_paginas,materiais_assuntos(assunto_id)'

export class ErroMaterial extends Error {}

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

  return { listar, ler, listarAssuntos, enviar, editar, excluir, reprocessar, linkPdf }
}

async function contarPaginas(bytes: ArrayBuffer) {
  try {
    const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
    GlobalWorkerOptions.workerSrc = worker
    const tarefa = getDocument({ data: new Uint8Array(bytes), stopAtErrors: true })
    try {
      return (await tarefa.promise).numPages
    }
    finally {
      await tarefa.destroy()
    }
  }
  catch {
    throw new ErroMaterial('Não foi possível ler as páginas. Confira se o PDF abre e não pede senha.')
  }
}
