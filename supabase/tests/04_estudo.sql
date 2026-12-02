begin;
\ir fixtures.psql
select plan(15);

insert into public.questoes (id, prova_id, assunto_id, origem, enunciado, alternativas, gabarito, justificativa, status, hash_conteudo) values
 ('bbbbbbbb-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', pg_temp.assunto('4'), 'gerada', 'Questão sobre mãos',
  '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'B', 'j', 'aprovada', 'x'),
 ('bbbbbbbb-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', pg_temp.assunto('3.1'), 'gerada', 'Questão sobre gotejamento',
  '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'D', 'j', 'aprovada', 'x'),
 ('bbbbbbbb-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', pg_temp.assunto('3.2'), 'oficial', 'Questão oficial 2025',
  '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'A', '', 'aprovada', 'x'),
 ('bbbbbbbb-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', pg_temp.assunto('3.2'), 'oficial', 'Questão oficial em revisão',
  '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'A', '', 'em_revisao', 'x');
insert into public.questao_citacoes (questao_id, material_id, pagina, citacao, papel, verificada) values
 ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 1, 'medida isolada mais eficaz para prevenir infecções', 'gerador', true);

select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*)::int from public.questoes), 3, 'estudante não vê oficial em revisão');
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'novas')), 3, '3 questões novas');
select is((select citacoes -> 0 ->> 'pagina' from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'novas')
            where id = 'bbbbbbbb-0000-4000-8000-000000000001'), '1', 'questão traz referência (página)');
select is((select correta from public.registrar_resposta('bbbbbbbb-0000-4000-8000-000000000001', 'a', 'cccccccc-0000-4000-8000-000000000001')), false,
  'resposta errada corrigida no servidor (minúscula aceita)');
select is((select correta from public.registrar_resposta('bbbbbbbb-0000-4000-8000-000000000001', 'A', 'cccccccc-0000-4000-8000-000000000001')), false,
  'reenvio com mesmo id_cliente é idempotente');
select is((select count(*)::int from public.respostas), 1, 'só 1 resposta gravada');
select is((select correta from public.registrar_resposta('bbbbbbbb-0000-4000-8000-000000000002', 'D', gen_random_uuid(), 30000)), true, 'resposta certa');
select throws_ok($$ select public.registrar_resposta('bbbbbbbb-0000-4000-8000-000000000002', 'D', gen_random_uuid(), null, 'nova', now() + interval '1 day') $$,
  '22023', null, 'rejeita data de resposta no futuro');
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'treino')), 1, 'modo treino (revisão das erradas)');
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'prova_real')), 1, 'modo prova real');
select is((select total::int from public.desempenho_por_assunto('00000000-0000-4000-8000-000000000001', 1) where codigo = '3'), 1,
  'desempenho agrega a folha 3.1 no assunto 3');
select is((select taxa from public.evolucao_desempenho('00000000-0000-4000-8000-000000000001', 'dia')), 0.5000, 'evolução diária 50%');
select is((select respondidas::int from public.resumo_estudo('00000000-0000-4000-8000-000000000001')), 2, 'resumo conta 2 respostas');

select lives_ok($$ select public.contestar_questao('bbbbbbbb-0000-4000-8000-000000000002', 'gabarito duvidoso') $$, 'contestar');
reset role;
select throws_ok($$ update public.questoes set status = 'aprovada' where id = 'bbbbbbbb-0000-4000-8000-000000000002' $$,
  '23514', null, 'contestada não volta ao estoque nem pelo superusuário');

select * from finish();
rollback;
