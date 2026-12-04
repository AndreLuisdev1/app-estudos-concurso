import assert from 'node:assert/strict'
import { compararGeradores, compararOcr, taxaCaracteresCorretos } from './avaliar.ts'
import { casosFicticios, modelosFicticios, paginasFicticias, provedoresFicticios } from './ficticio.ts'

Deno.test('compara os dois geradores nos mesmos casos e produz um relatório reproduzível', async () => {
  const executar = async () => {
    const provedores = provedoresFicticios()
    const relatorio = await compararGeradores(modelosFicticios, casosFicticios, provedores, () => 0)
    assert.deepEqual(provedores.chamadas, ['principal', 'reserva', 'principal', 'reserva'])
    assert.deepEqual(provedores.pedidos[0]?.mensagens, provedores.pedidos[1]?.mensagens)
    assert.deepEqual(provedores.pedidos[2]?.mensagens, provedores.pedidos[3]?.mensagens)
    return relatorio
  }

  const relatorio = await executar()
  assert.deepEqual(relatorio, await executar())
  assert.deepEqual(relatorio.casos.map(caso => caso.resultados.map(resultado => resultado.status)), [
    ['para_revisao', 'citacao_invalida'], ['para_revisao', 'recusa'],
  ])
  assert.equal(relatorio.casos[0]?.resultados[0]?.tokens_entrada, 20)
  assert.equal(relatorio.casos[0]?.resultados[0]?.latencia_ms, 0)
})

Deno.test('OCR conta edições e preserva a diferença entre letras com e sem acento', () => {
  assert.equal(taxaCaracteresCorretos('pé', 'pe\u0301'), 1)
  assert.equal(taxaCaracteresCorretos('pé', 'pe'), 0.5)
  assert.equal(taxaCaracteresCorretos('pé', 'pés'), 0.5)
  assert.equal(taxaCaracteresCorretos('pé', 'péssimo'), 0)
})

Deno.test('gerador tenta uma correção de JSON e soma o uso das duas chamadas', async () => {
  const provedores = provedoresFicticios()
  provedores.json.unshift('JSON inválido')
  const relatorio = await compararGeradores(modelosFicticios, casosFicticios.slice(0, 1), provedores, () => 0)
  assert.deepEqual(provedores.chamadas, ['principal', 'principal', 'reserva'])
  assert.equal(relatorio.casos[0]?.resultados[0]?.tokens_entrada, 40)
  assert.equal(relatorio.casos[0]?.resultados[0]?.status, 'para_revisao')
})

Deno.test('compara o OCR dos dois modelos contra a mesma transcrição', async () => {
  const provedores = provedoresFicticios()
  const relatorio = await compararOcr(modelosFicticios, paginasFicticias, provedores, () => 0)
  assert.deepEqual(provedores.chamadas, ['principal', 'reserva'])
  assert.equal(relatorio.resumo[0]?.taxa_media, 1)
  assert.ok((relatorio.resumo[1]?.taxa_media ?? 1) < 1)
})
