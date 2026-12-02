---
name: migracao-banco
description: Use ao criar ou alterar tabela, coluna, índice, gatilho, função (RPC), política RLS, grant, bucket ou job em supabase/migrations deste projeto. Cobre migração nova, teste pgTAP e conferência em dois fusos. Não use para consulta de leitura, nem para mudar migração já aplicada (crie outra).
---

# Migração de banco (Supabase) com RLS e pgTAP

Complementa `$supabase` e `$supabase-postgres-best-practices` (guias oficiais). Aqui ficam as regras **deste** projeto. Em conflito com um guia genérico, valem esta skill e o desenho (por exemplo: aqui a migração é escrita à mão e testada com pgTAP, não gerada com `db pull`).

## Antes de escrever

1. Leia no desenho a §7 (banco), em especial §7.4 (matriz de segurança) e §7.5 (RPCs). Confira se a mudança já existe: `rg -n "nome_da_coisa" supabase/`.
2. Nunca edite uma migração existente em `supabase/migrations/`. Crie a próxima: `npx supabase migration new descricao_curta`. Nome em pt-BR, sem acento, `snake_case`.
3. Escreva o teste pgTAP **antes** (ou junto). Arquivo novo em `supabase/tests/NN_assunto.sql`, com o próximo número livre.

## Regras da migração

- Tabela nova em `public`: `enable row level security` na mesma migração, política com `to authenticated` (ou `to anon` só se o desenho mandar), `(select auth.uid())` embrulhado em `select` e `with check` em toda política de `update` e `insert`.
- Privilégios: o projeto revoga tudo por padrão (`000500_rls_privilegios.sql`). Conceda o mínimo, por coluna quando der (`grant update (col) on ...`). **Função nova não é executável por ninguém**: acrescente `grant execute on function public.nome(tipos) to authenticated` só se a tela chama, e `service_role` para o pipeline.
- `SECURITY DEFINER`: só quando a função escreve onde o cliente não escreve. Sempre `set search_path = ''`, nomes qualificados (`public.tabela`) e `eh_membro()` ou `eh_admin()` logo no começo. Nunca use `SECURITY DEFINER` para "resolver" erro de permissão.
- View: `with (security_invoker = true)`.
- Papel do usuário: nunca use `user_metadata` para autorização.
- Erro de negócio: `raise exception` com código estável (padrão do projeto: `DL001`, `42501`). A tela traduz o código.
- Instante em `timestamptz`. Data local só nas bordas, com o fuso do estudo (`public.fuso_estudo()`); nunca offset fixo.
- Nenhuma prova, edital, material, questão ou dado pessoal em migração. Dado de exemplo vai em `seed-dev.sql`.
- Tabela exposta e consulta nova: crie o índice (chave estrangeira sem índice é erro comum; ver `$supabase-postgres-best-practices`).

## Teste pgTAP

- Cada arquivo: `begin; \ir fixtures.psql; select plan(n); ...; select * from finish(); rollback;`.
- Não dependa de `seed-dev.sql`. `fixtures_base.psql` cria usuários e `fixtures.psql` a prova de teste; acrescente ali o que faltar.
- Cubra: anônimo (42501), autenticado fora da lista branca (não vê nada), estudante, admin, e a RLS de **cada** operação nova. Use `has_function_privilege` para função interna.
- Teste o caminho de erro, não só o feliz. Um teste novo precisa **falhar** sem a migração (confira revertendo a mudança uma vez).

## Rodar

```
npm run db:test            # com Docker (supabase start); pgTAP em UTC e Pacific/Kiritimati
testes-locais/testar.sh    # sem Docker (Postgres local; usa o stub do Supabase)
```

Os dois fusos precisam dar o mesmo resultado. Rode também `npx supabase db advisors` (CLI v2.81.3 ou mais nova; confira as opções com `--help`) e corrija o que ele apontar.

## Ao terminar

- Atualize a contagem de asserções no desenho (§0.2 e §16) e o guia dos testes, se existir.
- Diga qual teste prova cada regra nova. Rode `$encerrar-etapa` se a etapa acabou.
