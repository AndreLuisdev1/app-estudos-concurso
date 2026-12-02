begin;
do $$
begin
  if exists (select 1 from public.provas)
    or exists (select 1 from public.materiais)
    or exists (select 1 from public.questoes) then
    raise exception 'Use um banco de testes sem seed (npm run db:reset:vazio).';
  end if;
end $$;
\ir cron-fixture.psql
\ir executar-jobs.psql
do $$
begin
  if exists (select 1 from public.lotes_geracao)
    or exists (select 1 from public.tarefas_geracao)
    or exists (select 1 from pg_temp.chamadas_cron) then
    raise exception 'O cron fez trabalho com banco vazio.';
  end if;
end $$;
\echo Cron com banco vazio: 0 lotes, 0 chamadas.
rollback;
