import { describe, expect, it } from 'vitest'
import { lerEdital, validarAssuntos } from '../../app/lib/edital'

describe('validação do edital', () => {
  const assuntos = [
    { codigo: '3', nome: 'Parte geral', filhos: [{ codigo: '3.1', nome: 'Conceitos' }] },
    { codigo: '4', nome: 'Prática', peso: 2 },
  ]

  it('aceita a lista e o documento com assuntos e dados da prova', () => {
    expect(lerEdital(JSON.stringify(assuntos))).toEqual({ assuntos })
    expect(lerEdital(JSON.stringify({ prova: { nome: 'Prova fictícia' }, assuntos }))).toEqual({
      prova: { nome: 'Prova fictícia' }, assuntos,
    })
  })

  it('recusa JSON inválido e listas vazias', () => {
    expect(lerEdital('{')).toEqual({ erro: 'O texto não é um JSON válido.' })
    for (const valor of [null, {}, []]) {
      expect(validarAssuntos(valor)).toEqual({ erro: 'O edital precisa de pelo menos um assunto.' })
    }
  })

  it('recusa campos ausentes, tipos inválidos e códigos que o banco não aceita', () => {
    for (const item of [null, { codigo: '1' }, { codigo: '1', nome: ' ' }, { codigo: '1', nome: 8 }]) {
      expect(validarAssuntos([item])).toHaveProperty('erro')
    }
    expect(validarAssuntos([{ codigo: '1..A', nome: 'Parte' }])).toHaveProperty('erro')
    expect(validarAssuntos([{ codigo: '1', nome: 'Parte', filhos: null }])).toHaveProperty('erro')
    expect(validarAssuntos([{ codigo: '1', nome: 'Parte', descricao: false }])).toHaveProperty('erro')
  })

  it('confere o prefixo do pai e detecta códigos repetidos em ramos diferentes', () => {
    expect(validarAssuntos([{ codigo: '1', nome: 'Pai', filhos: [{ codigo: '11.2', nome: 'Filho' }] }]))
      .toEqual({ erro: 'O código 11.2 deve começar com 1.' })
    expect(validarAssuntos([...assuntos, { codigo: '3.1', nome: 'Repetido' }]))
      .toEqual({ erro: 'O código 3.1 aparece mais de uma vez.' })
  })

  it('aceita pesos nulos e números decimais no intervalo do banco', () => {
    expect(validarAssuntos([{ codigo: '1', nome: ' Nome ', peso: '2.5', descricao: null }]))
      .toEqual({ assuntos: [{ codigo: '1', nome: 'Nome', peso: 2.5, descricao: null }] })
    expect(validarAssuntos([{ codigo: '1', nome: 'Parte', peso: '' }]))
      .toEqual({ assuntos: [{ codigo: '1', nome: 'Parte', peso: null }] })
    for (const peso of [0, -1, 0.001, 10000, 'texto', true]) {
      expect(validarAssuntos([{ codigo: '1', nome: 'Parte', peso }])).toHaveProperty('erro')
    }
  })
})
