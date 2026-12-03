begin;
\ir fixtures.psql
select plan(16);

select ok(not has_function_privilege('anon', 'public.escolher_modelo(public.etapa_pipeline,text[],integer,text[])', 'execute'),
  'anônimo não consulta a seleção interna');
select ok(not has_function_privilege('authenticated', 'public.proxima_cota_etapa(public.etapa_pipeline,integer)', 'execute'),
  'sessão autenticada não consulta cotas internas');
select pg_temp.como_servico();

update public.provedores_modelo set limite_rpm = 1 where id = 'groq:openai/gpt-oss-120b';
select ok(public.reservar_cota('groq:openai/gpt-oss-120b', 400), 'primeira reserva dentro do RPM');
select ok(not public.reservar_cota('groq:openai/gpt-oss-120b', 400), 'reserva em andamento já ocupa o RPM');
select is(public.proxima_cota_provedor('groq:openai/gpt-oss-120b', 400), now() + interval '1 minute',
  'retomada após vencer a janela da reserva');
select is((select id from public.escolher_modelo('respondedor', '{}', 400)), 'groq:qwen/qwen3.8-27b',
  'seleção considera as reservas que ainda não têm log');
select is((select id from public.escolher_modelo('auditor', array['openai'], 400, array['groq:qwen/qwen3.8-27b'])),
  'groq:openai/gpt-oss-20b', 'fallback pula o modelo anterior');

select public.registrar_execucao('groq:openai/gpt-oss-120b', 'respondedor', 400, 100, 50, 10, 429, false,
  'cota', p_bloquear_ate => now() + interval '2 hours');
select public.registrar_execucao('groq:openai/gpt-oss-120b', 'respondedor', 0, 0, 0, 20, 429, false,
  'cota', p_bloquear_ate => now() + interval '1 hour');
select is((select bloqueado_ate from public.uso_provedor where provedor_modelo_id = 'groq:openai/gpt-oss-120b'),
  now() + interval '2 hours', '429 posterior não encurta o bloqueio');
select is((select tokens from public.uso_provedor where provedor_modelo_id = 'groq:openai/gpt-oss-120b'),
  150, 'substitui a estimativa pelo uso real');

update public.uso_provedor set dia = dia - 1 where provedor_modelo_id = 'groq:openai/gpt-oss-120b';
select ok(not public.reservar_cota('groq:openai/gpt-oss-120b', 400), 'virada do dia não remove o bloqueio do 429');
select is(public.proxima_cota_provedor('groq:openai/gpt-oss-120b', 400), now() + interval '2 hours',
  'recupera bloqueio absoluto a partir do dia anterior');

update public.provedores_modelo set limite_tpd = 1000 where id = 'cloudflare:@cf/baai/bge-m3';
select is(public.proxima_cota_etapa('embedding', 950), ((now() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC',
  'TPD esgotado adia para a virada no fuso do provedor');

update public.provas set geracao_ativa = true;
select public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001');
create temp table tarefa_com_cota as select * from public.reivindicar_tarefa();
select public.adiar_tarefa((select id from tarefa_com_cota), now() + interval '2 hours', 'cota');
select is((select t.status::text from public.tarefas_geracao t join tarefa_com_cota x using (id)),
  'aguardando_cota', 'devolve a tarefa à fila');
select is((select t.proxima_execucao_em from public.tarefas_geracao t join tarefa_com_cota x using (id)),
  now() + interval '2 hours', 'respeita o horário do Retry-After');
select is((select t.tentativas from public.tarefas_geracao t join tarefa_com_cota x using (id)),
  0, 'adiamento por cota não gasta tentativa');
select is((select t.bloqueada_ate from public.tarefas_geracao t join tarefa_com_cota x using (id)),
  null, 'devolve a concessão ao adiar');

select * from finish();
rollback;
