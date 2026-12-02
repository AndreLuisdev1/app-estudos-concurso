begin;
\ir fixtures.psql
select plan(10);
insert into public.materiais (id, prova_id, tipo, titulo, status, ano, gabarito_oficial)
values ('aaaaaaaa-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'prova_anterior', 'Caderno 2025', 'pronto', 2025,
        '{"1":"C","2":"X"}');
select pg_temp.como_servico();
select is(public.inserir_questoes_oficiais('aaaaaaaa-0000-4000-8000-000000000003', '[
  {"numero":1,"enunciado":"Sobre IRAS, é correto afirmar:","assunto_codigo":"4","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]},
  {"numero":2,"enunciado":"Questão anulada","assunto_codigo":"4","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]},
  {"numero":3,"enunciado":"Sem gabarito","assunto_codigo":"4","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]},
  {"numero":1,"enunciado":"Malformada","assunto_codigo":"4","alternativas":[{"letra":"A","texto":"a"}]}
]'), 2, 'insere 2 (ignora sem gabarito e malformada)');
select is((select gabarito from public.questoes where numero_original = 1), 'C', 'gabarito vem do oficial, não da IA');
select is((select status::text from public.questoes where numero_original = 2), 'retirada', 'anulada entra retirada');
select is((select status::text from public.questoes where numero_original = 1), 'em_revisao', 'oficial aguarda revisão do admin');
reset role;
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*)::int from public.questoes where origem = 'oficial'), 1, 'estudante não vê a em revisão (só a retirada, que não entra no estudo)');
reset role;
select pg_temp.como('11111111-1111-4111-8111-111111111111');
update public.questoes set status = 'aprovada' where numero_original = 1;
select is((select status::text from public.questoes where numero_original = 1), 'aprovada', 'admin aprova oficial');
select throws_ok($$ update public.questoes set gabarito = 'A' where numero_original = 1 $$, '42501', null, 'admin não altera gabarito oficial');
reset role;
select pg_temp.como_servico();
select is((select proximidade from public.exemplos_estilo('00000000-0000-4000-8000-000000000001', pg_temp.assunto('4'), 3) limit 1), 0,
  'few-shot prefere questão oficial do mesmo assunto');
reset role;
-- trocar de banca = desmarcar o material antigo como referência de estilo (as questões continuam disponíveis para estudo)
update public.materiais set estilo_referencia = false, banca = 'Funcamp' where id = 'aaaaaaaa-0000-4000-8000-000000000003';
select pg_temp.como_servico();
select is((select count(*)::int from public.exemplos_estilo('00000000-0000-4000-8000-000000000001', pg_temp.assunto('4'), 3)), 0,
  'material desmarcado como referência de estilo não vira few-shot');
reset role;
select is((select count(*)::int from public.questoes where origem = 'oficial' and status = 'aprovada'), 1, 'mas a questão oficial segue no estoque de estudo');
select * from finish();
rollback;
