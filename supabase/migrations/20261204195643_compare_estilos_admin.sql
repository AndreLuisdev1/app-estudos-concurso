create function public.estilo_admin(p_prova uuid)
returns table (origem public.origem_questao, total bigint, media_enunciado numeric, media_alternativa numeric,
               negativas_pct numeric, casos_pct numeric, exemplos bigint, bancas_referencia text[])
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  return query
    select q.origem, count(*), round(avg(length(q.enunciado)), 1),
           round(sum(a.caracteres) / nullif(sum(a.quantidade), 0), 1),
           round(100.0 * count(*) filter (where q.enunciado ~* '\m(incorretas?|exceto)\M') / count(*), 1),
           round(100.0 * count(*) filter (where q.enunciado ~* '\m(paciente|homem|mulher|menino|menina)\M|\m[0-9]{1,3}[[:space:]]+anos?\M') / count(*), 1),
           count(*) filter (where q.origem = 'oficial' and (q.material_id is null or m.estilo_referencia)),
           coalesce(array_agg(distinct m.banca order by m.banca) filter (
             where q.origem = 'oficial' and m.estilo_referencia and m.banca is not null and trim(m.banca) <> ''
           ), array[]::text[])
      from public.questoes q
      left join public.materiais m on m.id = q.material_id
      cross join lateral (
        select sum(length(alternativa ->> 'texto')) as caracteres, count(*) as quantidade
          from jsonb_array_elements(q.alternativas) alternativa
      ) a
     where q.prova_id = p_prova and q.status = 'aprovada'
     group by q.origem;
end $$;

revoke all on function public.estilo_admin(uuid) from public, anon, authenticated;
grant execute on function public.estilo_admin(uuid) to authenticated;

create function public.espaco_admin()
returns table (banco_bytes bigint, arquivos_bytes bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  return query
    select pg_database_size(current_database()), coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
      from storage.objects o
     where o.bucket_id in ('materiais', 'ocr-temp') and o.metadata ->> 'size' ~ '^[0-9]{1,18}$';
end $$;

revoke all on function public.espaco_admin() from public, anon, authenticated;
grant execute on function public.espaco_admin() to authenticated;
