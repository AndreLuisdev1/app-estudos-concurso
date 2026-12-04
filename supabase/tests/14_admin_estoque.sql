begin;
\ir fixtures.psql
select plan(7);

insert into public.questoes (prova_id, assunto_id, origem, enunciado, alternativas, gabarito, justificativa, status, hash_conteudo)
select '00000000-0000-4000-8000-000000000001', pg_temp.assunto('1'), 'gerada',
       'Enunciado fictício ' || situacao, '[{"letra":"A","texto":"Um"},{"letra":"B","texto":"Dois"},{"letra":"C","texto":"Três"},{"letra":"D","texto":"Quatro"},{"letra":"E","texto":"Cinco"}]',
       'A', 'Justificativa fictícia para as cinco opções.', situacao::public.status_questao, ''
  from (values ('aprovada'), ('em_revisao'), ('retirada')) v(situacao);
insert into public.provas (id, nome) values ('00000000-0000-4000-8000-000000000002', 'Outra prova de teste');

select pg_temp.como(null);
select throws_ok($$select public.estoque_admin('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'anônimo não consulta');
select pg_temp.como('33333333-3333-8333-8333-333333333333');
select throws_ok($$select public.estoque_admin('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'usuário fora da lista não consulta');
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select throws_ok($$select public.estoque_admin('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'estudante não consulta pendências');
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select aprovadas from public.estoque_admin('00000000-0000-4000-8000-000000000001') where codigo = '1'), 1::bigint, 'conta uma aprovada');
select is((select pendentes from public.estoque_admin('00000000-0000-4000-8000-000000000001') where codigo = '1'), 1::bigint, 'conta uma pendente e ignora retiradas');
select is((select pendentes + aprovadas from public.estoque_admin('00000000-0000-4000-8000-000000000001') where codigo = '2'), 0::bigint, 'inclui assunto sem estoque');
select is((select count(*) from public.estoque_admin('00000000-0000-4000-8000-000000000002')), 0::bigint, 'isola por prova e aceita prova sem edital');

select * from finish();
rollback;
