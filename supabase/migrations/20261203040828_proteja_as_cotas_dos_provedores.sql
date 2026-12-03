-- O RPM conta reservas desde o início da chamada, inclusive sem log de execução.
alter table public.uso_provedor add column reservas_recentes timestamptz[] not null default '{}';

create index uso_provedor_bloqueio on public.uso_provedor (provedor_modelo_id, bloqueado_ate desc)
  where bloqueado_ate is not null;

create function public.proxima_cota_provedor(p_modelo text, p_tokens int)
returns timestamptz language sql stable set search_path = '' as $$
  select greatest(
    now(),
    bloqueio.ate,
    reserva.instante + interval '1 minute',
    case when coalesce(u.requisicoes, 0) + 1 > floor(pm.limite_rpd * pm.margem_seguranca)
           or coalesce(u.tokens, 0) + greatest(p_tokens, 0) > floor(pm.limite_tpd * pm.margem_seguranca)
         then (d.dia + 1)::timestamp at time zone pm.fuso_reset end
  )
    from public.provedores_modelo pm
    cross join lateral (select (now() at time zone pm.fuso_reset)::date as dia) d
    left join public.uso_provedor u on u.provedor_modelo_id = pm.id and u.dia = d.dia
    left join lateral (
      select x.bloqueado_ate as ate from public.uso_provedor x
      where x.provedor_modelo_id = pm.id and x.bloqueado_ate > now()
      order by x.bloqueado_ate desc limit 1
    ) bloqueio on true
    left join lateral (
      select r.instante from public.uso_provedor x cross join lateral unnest(x.reservas_recentes) r(instante)
      where pm.limite_rpm is not null and x.provedor_modelo_id = pm.id and x.dia between d.dia - 1 and d.dia
        and r.instante > now() - interval '1 minute'
      order by r.instante desc offset greatest(pm.limite_rpm - 1, 0) limit 1
    ) reserva on true
    where pm.id = p_modelo and pm.ativo and pm.uso_producao_permitido
$$;

create function public.proxima_cota_etapa(p_etapa public.etapa_pipeline, p_tokens int)
returns timestamptz language sql stable set search_path = '' as $$
  select min(public.proxima_cota_provedor(pm.id, p_tokens))
    from public.provedores_modelo pm
   where pm.ativo and pm.uso_producao_permitido and p_etapa = any (pm.papeis)
$$;

create or replace function public.reservar_cota(p_modelo text, p_tokens_estimados int)
returns boolean language plpgsql set search_path = '' as $$
declare v_pm public.provedores_modelo%rowtype; v_dia date;
begin
  -- Serializa a decisão por modelo inclusive durante a troca de dia.
  select * into v_pm from public.provedores_modelo where id = p_modelo for no key update;
  if not found or not v_pm.ativo or not v_pm.uso_producao_permitido then return false; end if;
  if public.proxima_cota_provedor(p_modelo, p_tokens_estimados) > now() then return false; end if;

  v_dia := (now() at time zone v_pm.fuso_reset)::date;
  insert into public.uso_provedor as u (provedor_modelo_id, dia, requisicoes, tokens, reservas_recentes)
  values (p_modelo, v_dia, 1, greatest(p_tokens_estimados, 0),
          case when v_pm.limite_rpm is null then '{}' else array[now()] end)
  on conflict (provedor_modelo_id, dia) do update
    set requisicoes = u.requisicoes + 1,
        tokens = u.tokens + excluded.tokens,
        reservas_recentes = case when v_pm.limite_rpm is null then '{}'
          else array(select r from unnest(u.reservas_recentes) r where r > now() - interval '1 minute') || now() end;
  return true;
end $$;

create or replace function public.registrar_execucao(p_modelo text, p_etapa public.etapa_pipeline, p_tokens_estimados int,
                                          p_tokens_entrada int, p_tokens_saida int, p_latencia_ms int,
                                          p_http_status int, p_sucesso boolean, p_erro text default null,
                                          p_tarefa bigint default null, p_material uuid default null,
                                          p_bloquear_ate timestamptz default null)
returns void language plpgsql set search_path = '' as $$
declare v_dia date;
begin
  -- Usa o mesmo bloqueio da reserva na conciliação da cota.
  select (now() at time zone pm.fuso_reset)::date into v_dia
    from public.provedores_modelo pm where pm.id = p_modelo for no key update;
  update public.uso_provedor
     set tokens = greatest(tokens + coalesce(p_tokens_entrada, 0) + coalesce(p_tokens_saida, 0) - greatest(p_tokens_estimados, 0), 0),
         bloqueado_ate = greatest(p_bloquear_ate, bloqueado_ate)
   where provedor_modelo_id = p_modelo and dia = v_dia;
  if not found and p_bloquear_ate is not null then
    insert into public.uso_provedor (provedor_modelo_id, dia, bloqueado_ate) values (p_modelo, v_dia, p_bloquear_ate);
  end if;
  insert into public.execucoes_modelo (tarefa_id, material_id, etapa, provedor_modelo_id, tokens_entrada, tokens_saida,
                                       latencia_ms, http_status, sucesso, erro)
  values (p_tarefa, p_material, p_etapa, p_modelo, p_tokens_entrada, p_tokens_saida, p_latencia_ms, p_http_status, p_sucesso, left(p_erro, 2000));
end $$;

create function public.escolher_modelo(p_etapa public.etapa_pipeline, p_evitar_familias text[],
                                       p_tokens_estimados int, p_ignorar_modelos text[])
returns table (id text, provedor text, modelo text, familia text)
language sql stable set search_path = '' as $$
  select pm.id, pm.provedor, pm.modelo, pm.familia from public.provedores_modelo pm
   where pm.ativo and pm.uso_producao_permitido and p_etapa = any (pm.papeis)
     and not (pm.id = any (p_ignorar_modelos))
     and public.proxima_cota_provedor(pm.id, p_tokens_estimados) <= now()
   order by (pm.familia = any (p_evitar_familias)) asc, pm.prioridade asc, pm.id asc
   limit 1
$$;

create or replace function public.escolher_modelo(p_etapa public.etapa_pipeline, p_evitar_familias text[] default '{}',
                                       p_tokens_estimados int default 0)
returns table (id text, provedor text, modelo text, familia text)
language sql stable set search_path = '' as $$
  select * from public.escolher_modelo(p_etapa, p_evitar_familias, p_tokens_estimados, '{}'::text[])
$$;

revoke all on function public.proxima_cota_provedor(text, int),
  public.proxima_cota_etapa(public.etapa_pipeline, int),
  public.escolher_modelo(public.etapa_pipeline, text[], int, text[]) from public, anon, authenticated;
grant execute on function public.proxima_cota_provedor(text, int),
  public.proxima_cota_etapa(public.etapa_pipeline, int),
  public.escolher_modelo(public.etapa_pipeline, text[], int, text[]) to service_role;
