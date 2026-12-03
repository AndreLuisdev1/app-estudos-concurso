-- A fila automática só funciona quando o curador a habilita.
alter table public.provas alter column geracao_ativa set default false;
update public.provas set geracao_ativa = false where geracao_ativa;

-- O novo fluxo também usa o estado de revisão para questões geradas.
alter table public.questoes drop constraint questoes_check1;
alter table public.questoes
  add column lote_importacao uuid,
  add column item_importacao integer,
  add constraint questoes_item_importado unique (prova_id, lote_importacao, item_importacao);

-- Citações seguem a visibilidade da questão a que pertencem.
alter policy membros_leem on public.questao_citacoes using (
  exists (select 1 from public.questoes q where q.id = questao_id)
);

create function public.gravar_citacoes_geradas(p_prova uuid, p_questao uuid, p_citacoes jsonb)
returns void language plpgsql set search_path = '' as $$
declare v_c jsonb; v_material uuid; v_pagina int; v_trecho bigint;
begin
  if jsonb_typeof(p_citacoes) is distinct from 'array' or jsonb_array_length(p_citacoes) not between 1 and 6 then
    raise exception 'Informe de uma a seis citações.' using errcode = '22023';
  end if;
  for v_c in select value from jsonb_array_elements(p_citacoes) loop
    v_pagina := (v_c ->> 'pagina')::int;
    v_trecho := (v_c ->> 'trecho_id')::bigint;
    select m.id into v_material from public.materiais m
     where m.prova_id = p_prova and m.status = 'pronto'
       and case when v_c ? 'material_sha256' then m.sha256 = v_c ->> 'material_sha256'
                else m.id = (v_c ->> 'material_id')::uuid end;
    if v_material is null or length(v_c ->> 'citacao') not between 20 and 600
       or not exists (select 1 from public.paginas_material p
         where p.material_id = v_material and p.pagina = v_pagina
           and strpos(public.normalizar_texto(p.texto), public.normalizar_texto(v_c ->> 'citacao')) > 0)
       or (v_trecho is not null and not exists (select 1 from public.trechos t
         where t.id = v_trecho and t.material_id = v_material and v_pagina between t.pagina_inicio and t.pagina_fim)) then
      raise exception 'A citação não existe na página do material desta prova.' using errcode = '22023';
    end if;
    insert into public.questao_citacoes (questao_id, trecho_id, material_id, pagina, citacao, papel, verificada)
      values (p_questao, v_trecho, v_material, v_pagina, v_c ->> 'citacao', 'gerador', true);
  end loop;
end $$;

create function public.importar_lote_questoes(p_prova uuid, p_lote jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_lote uuid; v_formato public.formato_questao; v_assunto uuid; v_questao uuid;
  v_item record; v_resultado jsonb := '[]'; v_status text; v_erro text;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if (p_lote -> 'versao') is distinct from '1'::jsonb
     or jsonb_typeof(p_lote -> 'questoes') is distinct from 'array'
     or jsonb_array_length(p_lote -> 'questoes') not between 1 and 100 then
    raise exception 'Lote inválido. Use a versão 1 com até 100 questões.' using errcode = '22023';
  end if;
  v_lote := (p_lote ->> 'lote')::uuid;
  select formato into v_formato from public.provas where id = p_prova;
  if not found or v_lote is null then raise exception 'Informe a prova e o identificador do lote.' using errcode = '22023'; end if;
  -- Serializa os reenvios do mesmo lote sem bloquear edições de outros lotes.
  perform pg_advisory_xact_lock(hashtextextended(p_prova::text || v_lote::text, 0));
  for v_item in select value as dados, ordinality::int as numero
                from jsonb_array_elements(p_lote -> 'questoes') with ordinality loop
    v_erro := null;
    select id into v_questao from public.questoes
     where prova_id = p_prova and lote_importacao = v_lote and item_importacao = v_item.numero;
    v_status := 'existente';
    if v_questao is null then
      begin
        select id into v_assunto from public.assuntos_folha(p_prova) where codigo = v_item.dados ->> 'assunto';
        if not found or coalesce(length(trim(v_item.dados ->> 'enunciado')), 0) not between 20 and 2500
                     or coalesce(length(trim(v_item.dados ->> 'justificativa')), 0) not between 40 and 2000 then
          raise exception 'Informe um assunto-folha, enunciado e justificativa válidos.' using errcode = '22023';
        end if;
        if exists (select 1 from jsonb_array_elements(v_item.dados -> 'alternativas') a
          where coalesce(length(trim(a ->> 'texto')), 0) not between 1 and 600) then
          raise exception 'Alternativa inválida.' using errcode = '22023';
        end if;
        insert into public.questoes (prova_id, assunto_id, origem, formato, enunciado, alternativas, gabarito,
                                     justificativa, status, hash_conteudo, lote_importacao, item_importacao)
        values (p_prova, v_assunto, 'gerada', v_formato, v_item.dados ->> 'enunciado', v_item.dados -> 'alternativas',
                v_item.dados ->> 'gabarito', v_item.dados ->> 'justificativa', 'em_revisao', '', v_lote, v_item.numero)
        returning id into v_questao;
        perform public.gravar_citacoes_geradas(p_prova, v_questao, v_item.dados -> 'citacoes');
        v_status := 'importada';
      exception
        when unique_violation then v_questao := null; v_status := 'duplicada';
        when data_exception or integrity_constraint_violation then
          v_questao := null; v_status := 'invalida'; v_erro := sqlerrm;
      end;
    end if;
    v_resultado := v_resultado || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'item', v_item.numero, 'status', v_status, 'questao_id', v_questao, 'erro', v_erro)));
  end loop;
  return v_resultado;
end $$;

create function public.revisar_questao_gerada(p_questao uuid, p_status public.status_questao,
  p_questao_corrigida jsonb default null, p_citacoes jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_q public.questoes%rowtype; v_assunto uuid;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('aprovada', 'em_revisao', 'retirada') then
    raise exception 'Situação de revisão inválida.' using errcode = '22023';
  end if;
  select * into v_q from public.questoes where id = p_questao and origem = 'gerada' for update;
  if not found or v_q.status <> 'em_revisao' then raise exception 'Questão fora da revisão.' using errcode = '22023'; end if;
  if p_citacoes is not null then
    delete from public.questao_citacoes where questao_id = p_questao;
    perform public.gravar_citacoes_geradas(v_q.prova_id, p_questao, p_citacoes);
  end if;
  if p_status = 'aprovada' and (
    not exists (select 1 from public.questao_citacoes c where c.questao_id = p_questao)
    or exists (
      select 1 from public.questao_citacoes c
      where c.questao_id = p_questao and not exists (
        select 1 from public.materiais m join public.paginas_material p on p.material_id = m.id
         where m.id = c.material_id and m.prova_id = v_q.prova_id and m.status = 'pronto' and p.pagina = c.pagina
           and strpos(public.normalizar_texto(p.texto), public.normalizar_texto(c.citacao)) > 0
      )
    )
  ) then
    raise exception 'Confira as citações antes de aprovar.' using errcode = '22023';
  end if;
  v_assunto := v_q.assunto_id;
  if p_questao_corrigida ? 'assunto' then
    select id into v_assunto from public.assuntos_folha(v_q.prova_id) where codigo = p_questao_corrigida ->> 'assunto';
  end if;
  if p_status <> 'retirada' and not exists (select 1 from public.assuntos_folha(v_q.prova_id) where id = v_assunto) then
    raise exception 'Informe um assunto-folha válido.' using errcode = '22023';
  end if;
  update public.questoes set
    status = p_status, assunto_id = v_assunto,
    enunciado = coalesce(p_questao_corrigida ->> 'enunciado', v_q.enunciado),
    alternativas = coalesce(p_questao_corrigida -> 'alternativas', v_q.alternativas),
    gabarito = coalesce(p_questao_corrigida ->> 'gabarito', v_q.gabarito),
    justificativa = coalesce(p_questao_corrigida ->> 'justificativa', v_q.justificativa)
   where id = p_questao;
end $$;

revoke all on function public.gravar_citacoes_geradas(uuid,uuid,jsonb),
  public.importar_lote_questoes(uuid,jsonb),
  public.revisar_questao_gerada(uuid,public.status_questao,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.gravar_citacoes_geradas(uuid,uuid,jsonb) to service_role;
grant execute on function public.importar_lote_questoes(uuid,jsonb),
  public.revisar_questao_gerada(uuid,public.status_questao,jsonb,jsonb) to authenticated;


create or replace function public.abrir_lote_se_necessario(p_prova uuid)
returns uuid language plpgsql set search_path = '' as $$
declare v_pr public.provas%rowtype; v_lote uuid; v_tipo public.tipo_lote; v_deficit bigint; v_min int;
begin
  select * into v_pr from public.provas where id = p_prova and ativa and geracao_ativa for no key update;
  if not found then return null; end if;
  if exists (select 1 from public.lotes_geracao where prova_id = p_prova and status = 'aberto') then return null; end if;
  -- Sem material pronto não há o que gerar: não abre lote (evita queimar cota e tentativas à toa).
  v_min := greatest(coalesce((select (c.valor #>> '{}')::int from public.configuracoes c where c.chave = 'trechos_minimos_para_gerar'), 1), 1);
  if (select count(*) from (select 1 from public.trechos t join public.materiais m on m.id = t.material_id where t.prova_id = p_prova and t.embedding is not null and m.status = 'pronto' limit v_min) x) < v_min then
    return null;
  end if;
  select coalesce(sum(greatest(e.deficit - x.n, 0)), 0) into v_deficit
    from public.estoque_por_assunto(p_prova) e
    cross join lateral (select count(*) as n from public.questoes q where q.prova_id = p_prova
      and q.assunto_id = e.assunto_id and q.origem = 'gerada' and q.status = 'em_revisao') x;
  if v_deficit = 0 then return null; end if;
  v_tipo := case when exists (select 1 from public.respostas r join public.questoes q on q.id = r.questao_id
                               where q.prova_id = p_prova) then 'reposicao' else 'precarga' end;
  insert into public.lotes_geracao (prova_id, tipo, alvo_aprovadas, max_tentativas)
  values (p_prova, v_tipo, least(v_pr.tamanho_lote, v_deficit)::int,
          greatest(v_pr.max_tentativas_por_lote, least(v_pr.tamanho_lote, v_deficit)::int))
  returning id into v_lote;
  perform public.criar_tarefas_do_lote(v_lote, least(v_pr.tamanho_lote, v_deficit)::int);
  return v_lote;
end $$;

create or replace function public.criar_tarefas_do_lote(p_lote uuid, p_qtd int)
returns integer language plpgsql set search_path = '' as $$
declare v_prova uuid; v_n int;
begin
  select prova_id into v_prova from public.lotes_geracao where id = p_lote and status = 'aberto';
  if not found then return 0; end if;
  with taxa as (
    select q.assunto_id, (count(*) filter (where r.correta) + 1)::numeric / (count(*) + 2) as t
      from public.respostas r join public.questoes q on q.id = r.questao_id
     where q.prova_id = v_prova group by q.assunto_id
  ), pendentes as (   -- tarefas ainda vivas contam como estoque "a caminho"
    select assunto_id, count(*) as n from public.tarefas_geracao
     where prova_id = v_prova and status in ('pendente', 'em_andamento', 'aguardando_cota') group by assunto_id
  ), em_revisao as (
    select assunto_id, count(*) as n from public.questoes
    where prova_id = v_prova and origem = 'gerada' and status = 'em_revisao' group by assunto_id
  ), vagas as (       -- uma linha por unidade de déficit ainda não coberta
    select e.assunto_id, e.peso, coalesce(tx.t, 0.5) as t, gs.i
      from public.estoque_por_assunto(v_prova) e
      left join pendentes p on p.assunto_id = e.assunto_id
      left join em_revisao rev on rev.assunto_id = e.assunto_id
      left join taxa tx on tx.assunto_id = e.assunto_id
      cross join lateral generate_series(1, (e.deficit - coalesce(p.n, 0) - coalesce(rev.n, 0))::int) gs(i)
     where e.deficit - coalesce(p.n, 0) - coalesce(rev.n, 0) > 0
  )
  insert into public.tarefas_geracao (lote_id, prova_id, assunto_id)
  select p_lote, v_prova, v.assunto_id from vagas v
   order by v.i asc, v.t asc, v.peso desc nulls last, random()   -- round-robin entre assuntos
   limit p_qtd;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

create or replace function public.reivindicar_tarefa(p_lease_segundos int default 170)
returns setof public.tarefas_geracao language plpgsql set search_path = '' as $$
begin
  return query
  update public.tarefas_geracao t
     set status = 'em_andamento', bloqueada_ate = now() + make_interval(secs => p_lease_segundos), tentativas = t.tentativas + 1
   where t.id = (
     select x.id from public.tarefas_geracao x
       join public.lotes_geracao l on l.id = x.lote_id and l.status = 'aberto'
      join public.provas p on p.id = x.prova_id and p.ativa and p.geracao_ativa
      where x.proxima_execucao_em <= now()
        and (x.status in ('pendente', 'aguardando_cota')
             or (x.status = 'em_andamento' and x.bloqueada_ate < now()))
      order by x.proxima_execucao_em, x.id
      for update of x skip locked limit 1)
  returning t.*;
end $$;

create or replace function public.fechar_ou_repor(p_lote uuid)
returns void language plpgsql set search_path = '' as $$
declare v_l public.lotes_geracao%rowtype; v_vivas int; v_criadas int;
begin
  select * into v_l from public.lotes_geracao where id = p_lote for update;
  if v_l.status <> 'aberto' then return; end if;
  select count(*) into v_vivas from public.tarefas_geracao
   where lote_id = p_lote and status in ('pendente', 'em_andamento', 'aguardando_cota');
  if v_l.aprovadas >= v_l.alvo_aprovadas or (v_l.tentativas >= v_l.max_tentativas and v_vivas = 0) then
    update public.lotes_geracao set status = 'concluido', concluido_em = now() where id = p_lote;
    update public.tarefas_geracao set status = 'descartada', motivo_descarte = 'lote concluído'
     where lote_id = p_lote and status in ('pendente', 'aguardando_cota');
  elsif v_l.aprovadas + v_vivas < v_l.alvo_aprovadas and v_l.tentativas + v_vivas < v_l.max_tentativas then
    v_criadas := public.criar_tarefas_do_lote(p_lote, least(v_l.alvo_aprovadas - v_l.aprovadas - v_vivas,
                                                       v_l.max_tentativas - v_l.tentativas - v_vivas));
    if v_criadas = 0 and v_vivas = 0 then
      update public.lotes_geracao set status = 'concluido', concluido_em = now() where id = p_lote;
    end if;
  end if;
end $$;

create or replace function public.publicar_questao(p_tarefa bigint, p_questao jsonb, p_citacoes jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_t public.tarefas_geracao%rowtype; v_pr public.provas%rowtype; v_id uuid; v_c jsonb;
begin
  select * into v_t from public.tarefas_geracao where id = p_tarefa and status = 'em_andamento' for update;
  if not found then raise exception 'tarefa % não está em andamento', p_tarefa using errcode = '22023'; end if;
  select * into v_pr from public.provas where id = v_t.prova_id;
  begin
    insert into public.questoes (prova_id, assunto_id, origem, formato, enunciado, alternativas, gabarito, justificativa,
                                 status, lote_id, hash_conteudo)
    values (v_t.prova_id, v_t.assunto_id, 'gerada', v_pr.formato, p_questao ->> 'enunciado', p_questao -> 'alternativas',
            upper(p_questao ->> 'gabarito'), p_questao ->> 'justificativa', 'em_revisao', v_t.lote_id, 'tmp')
    returning id into v_id;
    perform public.gravar_citacoes_geradas(v_t.prova_id, v_id, p_citacoes);
  exception
    when unique_violation then perform public.descartar_tarefa(p_tarefa, 'questão duplicada'); return null;
    when data_exception or integrity_constraint_violation then
      perform public.descartar_tarefa(p_tarefa, 'questão ou citação inválida'); return null;
  end;
  update public.tarefas_geracao set status = 'concluida', etapa = 'verificacao', questao_id = v_id, bloqueada_ate = null
   where id = p_tarefa;
  update public.lotes_geracao set aprovadas = aprovadas + 1, tentativas = tentativas + 1 where id = v_t.lote_id;
  perform public.fechar_ou_repor(v_t.lote_id);
  return v_id;
end $$;

create function public.contexto_reposicao(p_tarefa bigint)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'assunto', a.nome, 'descricao', a.descricao, 'formato', p.formato,
    'num_alternativas', p.num_alternativas, 'estilo', p.estilo_banca, 'cargo', p.cargo, 'banca', p.banca,
    'trechos', coalesce((
      select jsonb_agg(to_jsonb(x)) from (
        select tr.id, tr.material_id, tr.pagina_inicio, tr.pagina_fim, left(tr.texto, 2400) as texto
        from public.trechos tr join public.materiais m on m.id = tr.material_id
        where tr.prova_id = p.id and m.status = 'pronto'
        order by exists (select 1 from public.materiais_assuntos ma where ma.material_id = m.id and ma.assunto_id = a.id) desc,
          ts_rank_cd(tr.fts, plainto_tsquery('portuguese'::regconfig, a.nome)) desc, tr.id
        limit 6
      ) x
    ), '[]'::jsonb),
    'exemplos_oficiais', coalesce((select jsonb_agg(to_jsonb(e)) from public.exemplos_estilo(p.id, a.id, 3) e), '[]'::jsonb),
    'exemplos_base', coalesce((
      select jsonb_agg(to_jsonb(e)) from (
        select q.enunciado, q.alternativas, q.gabarito, left(q.justificativa, 1000) as justificativa
        from public.questoes q
        where q.prova_id = p.id and q.lote_importacao is not null and q.status = 'aprovada'
        order by (q.assunto_id = a.id) desc nulls last, q.aprovada_em desc, q.id
        limit 3
      ) e
    ), '[]'::jsonb),
    'enunciados_existentes', coalesce((
      select jsonb_agg(e.enunciado) from (
        select left(q.enunciado, 250) as enunciado from public.questoes q
        where q.prova_id = p.id and q.assunto_id = a.id
        order by q.criado_em desc, q.id limit 15
      ) e
    ), '[]'::jsonb),
    'tokens', coalesce((select (valor ->> 'gerador')::int from public.configuracoes where chave = 'tokens_estimados'), 7000)
  )
  from public.tarefas_geracao t
  join public.provas p on p.id = t.prova_id and p.ativa and p.geracao_ativa
  join public.assuntos_folha(t.prova_id) a on a.id = t.assunto_id
  where t.id = p_tarefa and t.status = 'em_andamento'
$$;

revoke all on function public.contexto_reposicao(bigint) from public, anon, authenticated;
grant execute on function public.contexto_reposicao(bigint) to service_role;

select cron.schedule('gerar-questoes', '* * * * *', $cron$
  select public.chamar_edge_function('gerar-questoes')
  where exists (
    select 1 from public.tarefas_geracao t
    join public.lotes_geracao l on l.id = t.lote_id and l.status = 'aberto'
    join public.provas p on p.id = t.prova_id and p.ativa and p.geracao_ativa
    where t.proxima_execucao_em <= now()
      and (t.status in ('pendente', 'aguardando_cota') or (t.status = 'em_andamento' and t.bloqueada_ate < now()))
  )
$cron$);
