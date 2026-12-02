-- =====================================================================
-- 000800 — Jobs agendados (pg_cron + pg_net + Vault)
-- Pré-requisitos no painel: Integrations > Cron e pg_net habilitados;
-- segredos no Vault (NUNCA no repositório):
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<segredo-aleatório-longo>', 'cron_secret');
-- As Edge Functions conferem o cabeçalho x-cron-secret (comparação em tempo
-- constante) e rodam com verify_jwt = false em supabase/config.toml.
-- pg_cron no Supabase agenda em UTC.
-- =====================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

create function public.chamar_edge_function(p_nome text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || p_nome,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 5000)
$$;
revoke all on function public.chamar_edge_function(text) from public, anon, authenticated;

-- Geração: a cada minuto, só invoca se houver tarefa pronta (poupa invocações).
select cron.schedule('gerar-questoes', '* * * * *', $$
  select public.chamar_edge_function('gerar-questoes')
   where exists (select 1 from public.tarefas_geracao t join public.lotes_geracao l on l.id = t.lote_id and l.status = 'aberto'
                  where t.proxima_execucao_em <= now()
                    and (t.status in ('pendente', 'aguardando_cota') or (t.status = 'em_andamento' and t.bloqueada_ate < now())))
$$);

-- Ingestão (OCR, fatiamento, embeddings): a cada 2 minutos, se houver trabalho.
select cron.schedule('ingestao', '*/2 * * * *', $$
  select public.chamar_edge_function('ingestao')
   where exists (select 1 from public.materiais m
                  where m.status in ('ocr_pendente', 'fatiamento_pendente', 'embeddings_pendentes')
                    and (m.bloqueado_ate is null or m.bloqueado_ate < now()) and m.tentativas < 20
                  union all
                 select 1 from public.materiais m
                  where m.tipo = 'prova_anterior' and m.status = 'pronto' and m.gabarito_oficial is not null
                    and m.questoes_extraidas_em is null and (m.bloqueado_ate is null or m.bloqueado_ate < now()))
$$);

-- Abre lotes de 20 quando falta estoque (pré-carga e reposição: mesmo mecanismo).
select cron.schedule('abrir-lotes', '*/15 * * * *', $$
  select public.abrir_lote_se_necessario(p.id) from public.provas p where p.ativa and p.geracao_ativa
$$);

-- Limpeza diária às 06:15 UTC (03:15 em São Paulo).
select cron.schedule('limpar-logs', '15 6 * * *', $$ select public.limpar_logs() $$);
