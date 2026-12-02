---
name: prompt-e-esquema
description: Use ao mudar um prompt em prompts/*.md ou um JSON Schema em esquemas/*.schema.json (gerador, respondedor, auditor, estruturação, OCR), ou o Zod e os testes que dependem deles. Mantém prompt, esquema, validação e exemplos andando juntos e versionados.
---

# Prompt e esquema

Prompt e esquema formam um contrato com o modelo. Mudar um sem o outro quebra o pipeline em silêncio.

## Passos

1. Leia o prompt e o esquema da etapa, e o trecho do desenho (§9.1 a §9.3, §10 para estilo da banca). Veja a versão atual do prompt (`versao_prompt`).
2. Decida se a mudança é de **conteúdo** (instruções, exemplos) ou de **contrato** (campo novo, tipo, obrigatório). Contrato muda o esquema, o Zod, o código que lê o campo e os testes.
3. Edite prompt e esquema no mesmo commit. Suba a versão do prompt (`v1` para `v2`). Para comparar taxa de aprovação entre versões (desenho §9.3), guarde a anterior em `prompts/historico/` (crie a pasta se não existir).
4. Esquema: JSON Schema 2020-12. Valide o esquema contra o metaesquema e contra exemplos **positivos e negativos** (crie `esquemas/exemplos/` se não existir, com um arquivo por caso). O exemplo negativo prova que o esquema recusa o que deve recusar.
5. Atualize o Zod gerado do esquema e o `FakeAdapter` (respostas programadas) para o formato novo.
6. Nunca ponha no prompt trecho de prova real, material com copyright, dado pessoal ou chave. Prompt é público. Exemplos do estilo da banca vêm do banco (`estilo_referencia`), não do repositório.
7. Prompt em pt-BR, instrução direta, uma regra por frase. Diga o que fazer quando não souber (recusar e explicar), e que a saída é **somente** o JSON.

## Testes

- Vitest ou `deno test`: esquema aceita os positivos e recusa os negativos; o Zod e o esquema concordam nos mesmos casos.
- Pipeline com `FakeAdapter`: saída no formato novo chega ao fim; saída no formato antigo é recusada com erro claro.
- Qualidade de verdade (modelo real) se mede no harness (E10), manualmente. Não rode modelo real no CI.

## Ao terminar

Diga a versão nova do prompt, o que mudou no contrato (se mudou), e que a comparação com a versão anterior depende do harness. Se a etapa acabou, `$encerrar-etapa`.
