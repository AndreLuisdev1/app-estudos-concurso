begin;
\ir ../supabase/tests/fixtures.psql
\ir cron-fixture.psql
\ir executar-jobs.psql
do $$
begin
  if exists (select 1 from public.lotes_geracao) or exists (select 1 from pg_temp.chamadas_cron) then
    raise exception 'Com reposição desligada, o cron deveria permanecer ocioso.';
  end if;
end $$;
update public.provas set geracao_ativa = true;
\ir executar-jobs.psql
do $$
begin
  if (select count(*) from public.lotes_geracao) <> 1
    or not exists (select 1 from public.lotes_geracao where status = 'aberto' and alvo_aprovadas = 20)
    or (select count(*) from public.tarefas_geracao where status = 'pendente') <> 20 then
    raise exception 'O cron deveria abrir um lote de 20 tarefas.';
  end if;
  if (select array_agg(funcao) from pg_temp.chamadas_cron) is distinct from array['gerar-questoes'] then
    raise exception 'O cron deveria chamar apenas gerar-questoes uma vez.';
  end if;
end $$;
\echo Cron com material: 1 lote de 20 tarefas, 1 chamada a gerar-questoes.
rollback;
