-- Banco VAZIO é um estado normal (P1: prova e data só serão confirmadas depois).
-- Aqui só há usuários de teste; nenhuma prova, edital, material ou questão.
begin;
\ir fixtures_base.psql
select plan(20);

select is((select count(*)::int from (
             select 1 from public.provas union all select 1 from public.assuntos union all select 1 from public.materiais
             union all select 1 from public.trechos union all select 1 from public.questoes union all select 1 from public.respostas
             union all select 1 from public.lotes_geracao union all select 1 from public.tarefas_geracao) x), 0,
  'migrações não criam prova, edital, material, questão nem lote (seed é só de desenvolvimento)');
select cmp_ok((select count(*)::int from public.provedores_modelo), '>=', 11, 'configuração de provedores vem nas migrações');
select is((select count(*)::int from public.conquistas), 10, 'catálogo de conquistas vem nas migrações');
select is((select (valor ->> 'xp_acerto')::int from public.configuracoes where chave = 'gamificacao'), 10, 'parâmetros de gamificação configurados');

-- cron com banco vazio: não abre lote e não chama nenhuma Edge Function (2 ciclos dos 4 jobs, como o pg_cron: postgres, sem JWT)
select set_config('request.jwt.claims', '', true);
set local role postgres;
do $$ declare c text; begin
  for i in 1..2 loop
    for c in select command from cron.job order by jobid loop execute c; end loop;
  end loop;
end $$;
reset role;
select is((select count(*)::int from net.chamadas), 0, 'cron sem prova ativa não chama nenhuma Edge Function');
select is((select count(*)::int from public.lotes_geracao), 0, 'cron sem prova ativa não abre lote');

-- estudante: todas as telas têm resposta válida (estado vazio), nada dá erro
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is(public.prova_atual(), null::uuid, 'sem prova atual');
select is((select count(*)::int from public.estado_do_dia()), 1, 'estado do dia devolve 1 linha mesmo sem prova');
select is((select prova_id from public.estado_do_dia()), null::uuid, 'estado do dia: prova nula');
select is((select meta from public.estado_do_dia()), 20, 'meta padrão (20) sem prova');
select is((select lembrete from public.estado_do_dia()), 'comece_hoje', 'lembrete inicial');
select is((select proximo_passo from public.estado_onboarding()), 'criar_prova', 'onboarding: primeiro passo é criar a prova');
select is((select tem_prova from public.estado_onboarding()), false, 'onboarding: sem prova');
select is((select count(*)::int from public.proximas_questoes(gen_random_uuid(), 10, 'novas')), 0, 'sem questões novas');
select is((select count(*)::int from public.proximas_questoes(gen_random_uuid(), 10, 'treino')), 0, 'sem treino');
select is((select respondidas::int from public.resumo_estudo(gen_random_uuid())), 0, 'resumo zerado');
select is((select count(*)::int from public.desempenho_por_assunto(gen_random_uuid(), 1)), 0, 'gráfico de desempenho vazio');
select is((select count(*)::int from public.evolucao_desempenho(gen_random_uuid(), 'dia')), 0, 'gráfico de evolução vazio');
select is((select count(*)::int from public.assuntos_mais_fracos(gen_random_uuid())), 0, 'sem assuntos fracos');
reset role;

-- admin: ativar prova inexistente falha com mensagem clara
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select throws_ok($$ select public.ativar_prova(gen_random_uuid()) $$, 'P0002', null, 'ativar prova inexistente');
reset role;
select * from finish();
rollback;
