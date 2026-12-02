begin;
\ir fixtures.psql
select plan(8);

prepare ins(jsonb, text, text) as
  insert into public.questoes (prova_id, assunto_id, origem, enunciado, alternativas, gabarito, justificativa, status, hash_conteudo)
  values ('00000000-0000-4000-8000-000000000001', pg_temp.assunto('4'), 'gerada', $3, $1, $2, 'porque sim', 'aprovada', 'x');

select lives_ok($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'C', 'Enunciado válido um') $$,
  'questão válida com 5 alternativas');
select throws_like($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"}]', 'A', 'Enunciado dois') $$,
  '%a prova exige 5%', 'rejeita nº de alternativas diferente do da prova');
select throws_like($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"F","texto":"e"}]', 'A', 'Enunciado três') $$,
  '%A, B, C%', 'rejeita letras fora de ordem');
select throws_like($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"A "},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'A', 'Enunciado quatro') $$,
  '%repetidas%', 'rejeita alternativas repetidas (após normalização)');
select throws_ok($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'F', 'Enunciado cinco') $$,
  '23514', null, 'rejeita gabarito fora das alternativas');
select throws_ok($$ execute ins('[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'B', '  ENUNCIADO   válido UM ') $$,
  '23505', null, 'rejeita questão duplicada (hash do enunciado normalizado)');
select is(public.normalizar_texto(E'preve-\nnir “infecções”  já'), 'prevenir "infecções" já', 'normalização junta hifenização e aspas');
select throws_ok($$ insert into public.assuntos (prova_id, pai_id, codigo, nome)
                    values ('00000000-0000-4000-8000-000000000001', pg_temp.assunto('3.1'), '99', 'x');
                    update public.assuntos set pai_id = pg_temp.assunto('99') where codigo = '3' and prova_id = '00000000-0000-4000-8000-000000000001' $$,
  '23514', null, 'árvore de assuntos não aceita ciclo');

select * from finish();
rollback;
