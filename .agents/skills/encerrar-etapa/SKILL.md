---
name: encerrar-etapa
description: Use quando o André pedir para fechar, encerrar ou entregar uma etapa (E0 a E16) do plano do desenho, ou antes de abrir PR de uma etapa. Roda as verificações, confere que nada proibido foi para o repositório público, atualiza a documentação e prepara o commit. Só invoque quando pedido.
---

# Encerrar etapa

Uma etapa só está pronta quando cada critério de aceite do desenho §15 tem um comando que o prova e a saída foi lida.

## 1. Critérios

1. Abra a linha da etapa no desenho §15 (entregáveis e critérios de aceite). Faça uma lista: critério, comando que o prova, resultado.
2. Critério sem prova automatizada: diga qual falta e como o André confere à mão. Não marque como cumprido.

## 2. Verificações (rode e leia a saída)

```
npm run lint && npm run typecheck && npm test
npm run db:test                # se tocou em supabase/ (ou testes-locais/testar.sh sem Docker)
npm run test:e2e               # se tocou em telas (projetos vazio e com-dados)
npm run build                  # se tocou em telas
npm audit --audit-level=high   # dependência nova ou atualizada
```

Edge Functions: `deno test` e `deno check`. Falhou? Corrija a causa. **Não** apague, pule nem afrouxe teste para passar; se o teste está errado, explique por quê e peça aprovação.

## 3. Repositório público

```
bash .agents/skills/encerrar-etapa/scripts/verificar-repo-publico.sh
git status --short
git diff --stat
```

- O script confere arquivo proibido (PDF, `.env`, dump, chave) e padrões de segredo. Ele não substitui o `gitleaks` do CI.
- Leia o `git diff` inteiro procurando: dado pessoal, e-mail real, UUID real, trecho de prova ou de material, URL de projeto Supabase real, chave. Fixture só com dado fictício (`exemplo.test`).
- Dependência nova: está justificada? Pede conta ou cartão? (custo zero)

## 4. Documentação

- Atualize o desenho onde a etapa mudou o que ele diz (contagens, nomes, comandos). Registre a decisão tomada.
- README e guias: peça ao agente `documentador` (`.codex/agents/documentador.toml`) para escrever ou revisar o texto, e confira os fatos dele no código.
- Pendência que sobrou vai para uma lista "Pendências" no desenho, não para comentário solto.

## 5. Commit e PR

- Mensagens no padrão: `tipo(escopo): descrição em pt-BR, no imperativo`. Uma mudança lógica por commit.
- Branch própria; PR contra a `main`. **Não faça push, não abra PR e não mescle sem o André pedir** (regra 7 do AGENTS.md).
- A descrição do PR traz: o que mudou, os critérios de aceite com o comando e o resultado, o que não foi verificado.

## 6. Relatório final (para o André)

Etapa, critérios com prova (tabela), comandos rodados com o resultado, o que **não** foi verificado, riscos, próximo passo do plano.
