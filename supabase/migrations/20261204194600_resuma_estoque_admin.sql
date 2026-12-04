create index questoes_admin_fila on public.questoes (prova_id, status, criado_em desc, id)
  where status in ('em_revisao', 'aprovada');

create function public.estoque_admin(p_prova uuid)
returns table (assunto_id uuid, codigo text, nome text, aprovadas bigint, pendentes bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  return query
    with estoque as (
      select q.assunto_id, count(*) filter (where q.status = 'aprovada') as aprovadas,
             count(*) filter (where q.status = 'em_revisao') as pendentes
        from public.questoes q
       where q.prova_id = p_prova and q.status in ('em_revisao', 'aprovada')
       group by q.assunto_id
    )
    select a.id, a.codigo, a.nome, coalesce(e.aprovadas, 0), coalesce(e.pendentes, 0)
      from (select t.id, t.codigo, t.nome from public.assuntos t where t.prova_id = p_prova) a
      full join estoque e on e.assunto_id = a.id
     order by a.codigo nulls last;
end $$;

revoke all on function public.estoque_admin(uuid) from public, anon, authenticated;
grant execute on function public.estoque_admin(uuid) to authenticated;
