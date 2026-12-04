# AGENTS.md — Estudos da Julia

App de estudos para concurso (PWA), uso pessoal da Julia. Repositório **público** (portfólio do André) e **custo zero**.
Este arquivo é lido pelo Codex antes de cada tarefa. Mantenha-o curto: o detalhe está no desenho.

## Fonte de verdade

- `docs/DESENHO-APP-ESTUDOS.md` é o desenho técnico (produto, banco, pipeline, telas, plano E0–E16). `docs/DECISOES.md` tem as decisões do André.
- Se este arquivo e o desenho divergirem, vale o desenho. Se o desenho estiver errado, pare e avise; não corrija em silêncio.
- Um ponto "(a confirmar)" no desenho não é fato. Não o trate como regra.
- Para localizar relações no código, consulte o grafo local do Graphify quando estiver disponível. Confira o resultado nos arquivos de origem. O [guia do ambiente](docs/AMBIENTE-DEV.md) mostra como atualizar e consultar o grafo.

## Regras que nunca mudam

1. **Custo zero.** Não crie conta paga, não ative cobrança, não adicione serviço que peça cartão. Dúvida de preço: pare e pergunte.
2. **Repositório público.** Nunca commitar segredo, chave, `.env`, PDF, livro, caderno de prova, gabarito, questão real, dump de banco ou dado pessoal. Só dados fictícios (`exemplo.test`). Segredos ficam em `supabase secrets`, Vault e GitHub Actions secrets. `.env.example` sem valores.
3. **Nenhuma prova, banca ou data no código.** O app nasce vazio e tudo é configurável (desenho §0.1, itens 4a e 4b).
4. **Nenhum teste chama API de IA real.** Provedores sempre pelo `FakeAdapter`. A NVIDIA só aparece em `scripts/avaliar-modelos`.
5. **Uma etapa por vez**, na ordem do desenho §15. Não comece a próxima sem a atual fechada (skill `$encerrar-etapa`).
6. **Idioma:** interface, mensagens e comentários em pt-BR. Identificadores em pt-BR sem acento, como no SQL.
7. Ação externa (criar projeto Supabase remoto, `supabase db push`, `supabase secrets`, deploy, abrir PR, mexer em repositório de backup) só com o André pedindo naquela hora.

## Fluxo de cada etapa

1. Leia a etapa no desenho §15 e as seções que ela cita. Anote os critérios de aceite.
2. Escreva um plano curto (no máximo 10 linhas) e mostre antes de mexer. Em etapa grande, use `docs/superpowers/plans/AAAA-MM-DD-etapa.md`.
3. Teste primeiro quando a regra é lógica (Vitest, pgTAP, `deno test`). Veja o menor passo que prova o critério.
4. Implemente o mínimo que passa. Reaproveite o que já existe antes de criar arquivo, função ou dependência.
5. Rode as verificações da etapa (tabela abaixo) e leia a saída. "Deve funcionar" não vale; cole o resultado.
6. Feche com `$encerrar-etapa`: verificações, higiene do repositório público, documentação, commit.
7. Trabalhe em branch (`feat/e3-onboarding`) e abra PR. A `main` é protegida: entra só por PR com o check `verificar` verde.

Commits: Conventional Commits em português, no imperativo (`feat(banco): ...`, `fix(front): ...`). Toda dependência nova é justificada no commit.

## Ponytail

Use a menor mudança que entregue o pedido inteiro. Antes de editar, confira os chamadores, testes, dados e configurações que a mudança afeta. Em correções, resolva a causa no código compartilhado quando ela estiver lá.

1. Reaproveite o que o projeto já usa. Se faltar, tente a biblioteca padrão ou um recurso da plataforma, depois uma dependência já instalada.
2. Escreva só o código necessário agora. Preserve legibilidade, validação, tratamento de erros, segurança e acessibilidade.
3. Verifique a lógica nova e os fluxos afetados. No fechamento, registre as verificações pendentes e os riscos conhecidos.

Adaptado das [instruções do Ponytail](https://github.com/DietrichGebert/ponytail/blob/main/AGENTS.md).

## Comandos (os scripts nascem na etapa E0 e seguem os nomes do projeto da Rachel)

Gerenciador de pacotes: **npm** (como no projeto da Rachel; a v1.1 do desenho dizia pnpm). Node 22.

| Camada | Comando | Quando |
|---|---|---|
| Lint e tipos | `npm run lint` e `npm run typecheck` | Toda etapa |
| Lógica pura | `npm test` (Vitest, cobertura mínima 90% em `app/lib`) | Toda etapa com TS |
| Banco | `npm run db:test` (pgTAP em dois fusos). Sem Docker: `testes-locais/testar.sh` | Toda mudança em `supabase/` |
| Banco local | `npm run db:start`, `npm run db:reset`, `npm run db:reset:vazio` | Docker Desktop ligado |
| Edge Functions | `deno test` em `supabase/functions` | Etapas E7 a E9 |
| Telas | `npm run test:e2e` (Playwright + axe; projetos `vazio` e `com-dados`) | Toda etapa com tela |
| Build | `npm run build` (gera site estático) | E0 e antes de fechar etapa de tela |

## Banco de dados (`supabase/`)

- As 8 migrações e os 11 arquivos pgTAP já existem e estão testados. **Não reescreva migração aplicada.** Mudança = migração nova (`npx supabase migration new nome`) mais teste pgTAP novo. A skill `$migracao-banco` tem o passo a passo.
- Toda tabela de `public` tem RLS ligada, `revoke` do que não é necessário e `grant` explícito. Função `SECURITY DEFINER` só com `set search_path = ''`, nomes qualificados e checagem de `eh_membro()` ou `eh_admin()`. Função nova não é executável por ninguém até receber `grant execute`.
- Os testes pgTAP não dependem de seed (`fixtures_base.psql` e `fixtures.psql` criam o que precisam) e rodam em `UTC` e `Pacific/Kiritimati`.
- `seed-dev.sql` é só de desenvolvimento local. Nenhuma migração contém prova, edital, material, questão ou dado pessoal.
- Não gere migração com `supabase db diff` sem `--schema public`.
- O contrato de erro de negócio do banco é código estável (`DL001` para o teto de novas, `42501` para acesso negado). A tela traduz o código; não interprete texto de erro.

## IA (Edge Functions)

- A base inicial vem de lotes privados preparados pelo André no ChatGPT. O app valida as fontes e o admin aprova cada questão. Os modelos gratuitos sugerem reposições com exemplos já aprovados (§9 do desenho, decisão D17). Lotes reais ficam fora do repositório.
- Interface em `anexos/provedores.ts` (vira `supabase/functions/_shared/provedores/`). Trocar de modelo é mudar linha em `provedores_modelo`, não código.
- Toda resposta de modelo é validada com Zod gerado do JSON Schema da etapa, mesmo quando o provedor promete saída estruturada. Uma nova tentativa em JSON inválido; depois erro.
- Prompt e esquema mudam juntos e são versionados (`versao_prompt`). Skill: `$prompt-e-esquema`. Provedor novo: `$provedor-ia`.
- Respeite a cota: 429 vira `bloqueado_ate` e a tarefa é adiada, nunca descartada. Chave só em `Deno.env`, nunca em log.

## Telas (Nuxt 4 SPA, shadcn-vue, Tailwind v4)

- Componentes shadcn-vue só pela CLI (`npx shadcn-vue@latest add ...`); não copie código de componente à mão.
- **Toda tela nasce com estado vazio** (desenho §11.2) e nenhuma pode dar erro ou ficar em branco com o banco vazio. Skill: `$tela-com-estado-vazio`.
- Mobile primeiro (360 px), axe sem violação séria, `prefers-reduced-motion` respeitado.
- Lógica de regra fica em `app/lib` (função pura, testada). Componente só apresenta.

## Skills e agentes do projeto

| Nome | Uso |
|---|---|
| `$migracao-banco` | Migração nova com RLS, grants e pgTAP |
| `$tela-com-estado-vazio` | Tela nova ou alterada, com estado vazio e teste `vazio` |
| `$provedor-ia` | Adaptador de provedor, cota e `FakeAdapter` |
| `$prompt-e-esquema` | Mudar prompt e JSON Schema juntos, com versão e exemplos |
| `$encerrar-etapa` | Fechar uma etapa: verificações, repositório público, documentação |
| `$supabase` e `$supabase-postgres-best-practices` | Guias oficiais do Supabase (MIT, copiados; origem em `docs/skills-de-terceiros.md`) |
| agente `documentador` | Escreve README e docs em pt-BR sem sinais de texto de IA; não altera código |

Ferramentas de terceiros que o André instala na própria conta, fora do repositório: ver `docs/AMBIENTE-DEV.md`.

## Quando parar e perguntar

Prova, banca ou data (P1); qualquer coisa que custe dinheiro ou peça cartão; dependência nova com conta ou chave; mudança no que o desenho decidiu; teste que só passa mudando o teste; ação externa (regra 7).

## Ao terminar uma tarefa, diga

O que mudou (arquivos), o que rodou e o resultado, o que **não** verificou e qualquer risco. Sem resumo do que já está no diff.
