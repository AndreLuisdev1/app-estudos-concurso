begin;
\ir fixtures.psql
select plan(14);

-- anon
select pg_temp.como(null);
select throws_ok($$ select * from public.provas $$, '42501', null, 'anon não lê provas');
select throws_ok($$ select public.proximas_questoes('00000000-0000-4000-8000-000000000001') $$, '42501', null, 'anon não chama RPC');
reset role;

-- autenticado fora da lista branca
select pg_temp.como('33333333-3333-4333-8333-333333333333');
select is((select count(*)::int from public.provas), 0, 'intruso autenticado não vê provas');
select is((select count(*)::int from public.trechos), 0, 'intruso não vê trechos');
select throws_ok($$ select public.registrar_resposta(gen_random_uuid(), 'A', gen_random_uuid()) $$, '42501', null, 'intruso não registra resposta');
select throws_ok($$ insert into public.materiais (prova_id, tipo, titulo, criado_por) values ('00000000-0000-4000-8000-000000000001', 'livro', 'x', '33333333-3333-4333-8333-333333333333') $$,
  '42501', null, 'intruso não cria material');
reset role;

-- estudante
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*)::int from public.provas), 1, 'estudante vê a prova');
select lives_ok($$ insert into public.materiais (prova_id, tipo, titulo, criado_por) values ('00000000-0000-4000-8000-000000000001', 'apostila', 'Apostila nova', '22222222-2222-4222-8222-222222222222') $$,
  'estudante cria material (aba Materiais)');
select throws_ok($$ update public.materiais set status = 'pronto' where titulo = 'Apostila nova' $$, '42501', null,
  'estudante não muda status da ingestão direto');
select lives_ok($$ update public.materiais set titulo = 'Apostila renomeada' where titulo = 'Apostila nova' $$, 'estudante edita metadados');
select throws_ok($$ insert into public.assuntos (prova_id, codigo, nome) values ('00000000-0000-4000-8000-000000000001', '99', 'x') $$,
  '42501', null, 'estudante não edita o edital');
select is((select count(*)::int from public.tarefas_geracao), 0, 'estudante não vê fila do pipeline');
select is((select count(*)::int from public.provedores_modelo), 0, 'estudante não vê provedores');
reset role;

-- admin
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select count(*)::int from public.provedores_modelo), 11, 'admin vê provedores');
reset role;

select * from finish();
rollback;
