begin;
\ir fixtures.psql
select plan(19);
update public.provas set geracao_ativa = true;
select pg_temp.como_servico();

select is((select count(*)::int from public.assuntos_folha('00000000-0000-4000-8000-000000000001')), 13, '13 folhas no edital de exemplo');
select is((select sum(deficit)::int from public.estoque_por_assunto('00000000-0000-4000-8000-000000000001')), 130, 'déficit inicial 13×10');
select isnt(public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001'), null, 'abre lote');
select is((select tipo::text from public.lotes_geracao), 'precarga', 'sem respostas ainda = pré-carga');
select is((select count(*)::int from public.tarefas_geracao), 20, 'lote de 20 tarefas');
select is((select count(distinct assunto_id)::int from public.tarefas_geracao), 13, 'tarefas espalhadas por todas as folhas (round-robin)');
select is(public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001'), null, 'não abre 2º lote com um aberto');

-- reivindicação com lease e retomada
create temp table t1 as select * from public.reivindicar_tarefa(170);
select is((select status::text from t1), 'em_andamento', 'tarefa reivindicada');
select isnt((select id from public.reivindicar_tarefa(170)), (select id from t1), 'outra chamada pega outra tarefa');
select public.salvar_etapa((select id from t1), 'respondedor', '{"gerador": {"ok": true}}');
update public.tarefas_geracao set bloqueada_ate = now() - interval '1 second' where id = (select id from t1);
update public.tarefas_geracao set proxima_execucao_em = now() + interval '1 hour' where id <> (select id from t1);
select is((select etapa::text from public.reivindicar_tarefa(170)), 'respondedor', 'lease vencido: retoma da etapa salva');

-- publicar com citação inexistente => descarta e repõe
select is(public.publicar_questao((select id from t1),
  '{"enunciado":"Qual a medida mais eficaz?","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}],"gabarito":"A","justificativa":"Conforme o material."}',
  '[{"material_id":"aaaaaaaa-0000-4000-8000-000000000001","pagina":1,"citacao":"texto que não existe no material de jeito nenhum","papel":"gerador"}]'),
  null, 'citação inventada => não publica');
select is((select status::text from public.tarefas_geracao where id = (select id from t1)), 'descartada', 'tarefa descartada');
select is((select count(*)::int from public.tarefas_geracao where status in ('pendente','em_andamento','aguardando_cota')), 20, 'tarefa reposta (lote continua com 20 vivas)');

-- publicar válida (citação com hifenização de quebra de linha no PDF)
update public.tarefas_geracao set proxima_execucao_em = now() where status = 'pendente';
create temp table t2 as select * from public.reivindicar_tarefa(170);
select isnt(public.publicar_questao((select id from t2),
  '{"enunciado":"Qual a medida isolada mais eficaz?","alternativas":[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}],"gabarito":"A","justificativa":"Conforme o material."}',
  '[{"trecho_id":null,"material_id":"aaaaaaaa-0000-4000-8000-000000000001","pagina":1,"citacao":"medida isolada mais eficaz para prevenir infecções","papel":"gerador"}]'),
  null, 'citação real => publica');
select is((select status::text from public.questoes), 'em_revisao', 'sugestão válida aguarda revisão');

-- cotas
select ok(public.reservar_cota('groq:openai/gpt-oss-120b', 3500), 'reserva cota dentro do limite');
select ok(not public.reservar_cota('groq:openai/gpt-oss-120b', 190000), 'nega reserva que estoura TPD com margem de 90%');
select ok(not public.reservar_cota('nvidia:nvidia/nemotron-3-ultra-550b-a55b', 10), 'NVIDIA nunca é usada em produção');
select is((select familia from public.escolher_modelo('auditor', array['google','openai'], 4500)), 'alibaba',
  'auditor evita famílias do gerador e do respondedor');

select * from finish();
rollback;
