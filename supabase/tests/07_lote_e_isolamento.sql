begin;
\ir fixtures.psql
select plan(9);
update public.provas set tamanho_lote = 2, max_tentativas_por_lote = 3, geracao_ativa = true where id = '00000000-0000-4000-8000-000000000001';
select pg_temp.como_servico();
select isnt(public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001'), null, 'abre lote pequeno (2)');
-- 3 tentativas: descarta 2, publica 1 => esgota tentativas e fecha
create temp table a as select * from public.reivindicar_tarefa(170);
select public.descartar_tarefa((select id from a), 'respondedor discordou');
create temp table b as select * from public.reivindicar_tarefa(170);
select public.descartar_tarefa((select id from b), 'auditor reprovou');
select is((select count(*)::int from public.tarefas_geracao where status = 'pendente'), 1, 'repôs só até o teto de tentativas');
create temp table c as select * from public.reivindicar_tarefa(170);
select isnt(public.publicar_questao((select id from c),
  '{"enunciado":"Medida mais eficaz contra IRAS?","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}],"gabarito":"A","justificativa":"Conforme o material."}',
  '[{"material_id":"aaaaaaaa-0000-4000-8000-000000000001","pagina":1,"citacao":"medida isolada mais eficaz","papel":"gerador"}]'), null, 'publica 1');
create temp table d as select * from public.reivindicar_tarefa(170);
select is((select count(*)::int from d), 0, 'sem mais tarefas');
select is((select status::text from public.lotes_geracao), 'concluido', 'lote fecha ao esgotar tentativas');
select is((select tentativas from public.lotes_geracao), 3, '3 tentativas contadas');
select isnt(public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001'), null, 'cron abre o próximo lote');
reset role;

-- contexto do pg_cron: postgres, sem JWT
select set_config('request.jwt.claims', '', true);
set local role postgres;
select ok((select sum(deficit) from public.estoque_por_assunto('00000000-0000-4000-8000-000000000001')) > 0,
  'estoque visível no contexto do pg_cron (sem JWT) — senão o cron nunca abriria lotes');
reset role;

-- isolamento das respostas entre usuários
insert into public.respostas (usuario_id, questao_id, alternativa, correta, respondida_em, id_cliente)
select '11111111-1111-4111-8111-111111111111', id, 'A', true, now(), gen_random_uuid() from public.questoes limit 1;
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*)::int from public.respostas), 0, 'estudante não vê respostas de outro usuário');
reset role;
select * from finish();
rollback;
