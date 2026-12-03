-- A chamada pelo pg_net precisa durar mais do que a janela de trabalho da reposição.
create or replace function public.chamar_edge_function(p_nome text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/' || p_nome,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := case when p_nome = 'gerar-questoes' then 115000 else 5000 end)
$$;
