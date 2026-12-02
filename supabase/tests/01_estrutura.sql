begin;
\ir fixtures.psql
select plan(9);

select ok((select extversion from pg_extension where extname = 'vector') >= '0.7', 'pgvector >= 0.7 (halfvec + HNSW)');
select has_index('public', 'trechos', 'trechos_embedding_hnsw', 'índice HNSW nos embeddings');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 0, 'RLS ligada em todas as tabelas públicas');
select is((select count(*)::int from information_schema.role_table_grants
            where table_schema = 'public' and grantee = 'anon'), 0, 'anon não tem privilégio em nenhuma tabela');
select is((select count(*)::int from information_schema.routine_privileges
            where routine_schema = 'public' and grantee in ('anon', 'PUBLIC')), 0, 'anon/PUBLIC não executam funções');
select ok(not has_function_privilege('authenticated', 'public.publicar_questao(bigint,jsonb,jsonb)', 'execute'),
          'authenticated não publica questão (pipeline é só service_role)');
select ok(not has_function_privilege('authenticated', 'public.reservar_cota(text,integer)', 'execute'),
          'authenticated não mexe em cota');
select ok(not has_function_privilege('authenticated', 'public.chamar_edge_function(text)', 'execute'),
          'authenticated não dispara Edge Function');
select is((select count(*)::int from cron.job), 4, '4 jobs agendados');

select * from finish();
rollback;
