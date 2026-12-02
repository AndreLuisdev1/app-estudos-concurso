-- =====================================================================
-- 000300 — Índices e gatilhos de integridade
-- =====================================================================

-- Busca vetorial: HNSW com distância de cosseno em halfvec (pgvector >= 0.7).
-- Parâmetros padrão (m=16, ef_construction=64) bastam para dezenas de milhares
-- de trechos. Construir o índice ANTES da carga evita picos de WAL no disco
-- de 2 GB do plano Free (docs Supabase: Database size > WAL).
create index trechos_embedding_hnsw on public.trechos
  using hnsw (embedding extensions.halfvec_cosine_ops);
create index trechos_fts_gin       on public.trechos using gin (fts);
create index trechos_prova         on public.trechos (prova_id);
create index trechos_sem_embedding on public.trechos (material_id) where embedding is null;

create index assuntos_pai           on public.assuntos (pai_id);
create index materiais_prova_status on public.materiais (prova_id, status);
create index paginas_ocr_pendente   on public.paginas_material (material_id, pagina) where precisa_ocr;
create index materiais_assuntos_ass on public.materiais_assuntos (assunto_id);

create index questoes_estoque   on public.questoes (prova_id, assunto_id) where status = 'aprovada';
create index questoes_lote      on public.questoes (lote_id);
create index questoes_material  on public.questoes (material_id);
create index citacoes_questao   on public.questao_citacoes (questao_id);
create index citacoes_material  on public.questao_citacoes (material_id);
create index citacoes_trecho    on public.questao_citacoes (trecho_id);

create index respostas_usuario_questao on public.respostas (usuario_id, questao_id, respondida_em desc);
create index respostas_usuario_data    on public.respostas (usuario_id, respondida_em);
create index respostas_questao         on public.respostas (questao_id);
create index contestacoes_usuario      on public.contestacoes (usuario_id);

create unique index lote_aberto_por_prova on public.lotes_geracao (prova_id) where status = 'aberto';
create index tarefas_fila   on public.tarefas_geracao (proxima_execucao_em)
  where status in ('pendente', 'em_andamento', 'aguardando_cota');
create index tarefas_lote   on public.tarefas_geracao (lote_id);
create index tarefas_assunto on public.tarefas_geracao (prova_id, assunto_id);
create index execucoes_data on public.execucoes_modelo (provedor_modelo_id, criado_em);
create index execucoes_tarefa on public.execucoes_modelo (tarefa_id);
create index execucoes_material on public.execucoes_modelo (material_id);
create index perfis_prova on public.perfis (prova_atual_id);
create index materiais_criado_por on public.materiais (criado_por);

-- ------------------------------------------------------ atualizado_em
create function public.tg_atualizado_em() returns trigger
language plpgsql set search_path = '' as $$
begin new.atualizado_em := now(); return new; end $$;

create trigger provas_atualizado_em    before update on public.provas          for each row execute function public.tg_atualizado_em();
create trigger materiais_atualizado_em before update on public.materiais       for each row execute function public.tg_atualizado_em();
create trigger tarefas_atualizado_em   before update on public.tarefas_geracao for each row execute function public.tg_atualizado_em();

-- ------------------------------------------- árvore de assuntos sem ciclo
create function public.tg_assunto_sem_ciclo() returns trigger
language plpgsql set search_path = '' as $$
declare v_atual uuid := new.pai_id; v_passos int := 0;
begin
  while v_atual is not null loop
    if v_atual = new.id then
      raise exception 'ciclo na árvore de assuntos (%)', new.codigo using errcode = '23514';
    end if;
    select a.pai_id into v_atual from public.assuntos a where a.id = v_atual;
    v_passos := v_passos + 1;
    if v_passos > 20 then raise exception 'árvore de assuntos profunda demais' using errcode = '23514'; end if;
  end loop;
  return new;
end $$;
create trigger assuntos_sem_ciclo before insert or update of pai_id on public.assuntos
  for each row execute function public.tg_assunto_sem_ciclo();

-- --------------------------------------- normalização para citações/hash
-- Junta hifenização de quebra de linha, colapsa espaços, minúsculas e
-- uniformiza aspas/travessões. Usada na verificação de citações e no hash.
create function public.normalizar_texto(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select btrim(regexp_replace(
           translate(
             lower(regexp_replace(coalesce(p, ''), '(\w)-\s*\n\s*(\w)', '\1\2', 'g')),
             '“”„‘’´`–—' || chr(160), '"""''''''''--' || ' '),
           '\s+', ' ', 'g'))
$$;

-- ------------------------------------------------ validação de questões
create function public.tg_validar_questao() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_prova  public.provas%rowtype;
  v_letras text[];
  v_textos text[];
  v_n      int;
begin
  select * into v_prova from public.provas p where p.id = new.prova_id;
  v_n := jsonb_array_length(new.alternativas);
  if new.formato <> v_prova.formato then
    raise exception 'formato da questão (%) difere do formato da prova (%)', new.formato, v_prova.formato using errcode = '23514';
  end if;
  if v_n <> v_prova.num_alternativas then
    raise exception 'questão com % alternativas; a prova exige %', v_n, v_prova.num_alternativas using errcode = '23514';
  end if;
  select array_agg(e ->> 'letra' order by o), array_agg(public.normalizar_texto(e ->> 'texto') order by o)
    into v_letras, v_textos
    from jsonb_array_elements(new.alternativas) with ordinality as t(e, o);
  if new.formato = 'certo_errado' then
    if v_letras <> array['C', 'E'] then
      raise exception 'certo/errado exige alternativas C e E' using errcode = '23514';
    end if;
  elsif v_letras <> (select array_agg(chr(64 + i) order by i) from generate_series(1, v_n) i) then
    raise exception 'letras das alternativas devem ser A, B, C... em ordem' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(v_textos) x where x is null or x = '') then
    raise exception 'alternativa vazia' using errcode = '23514';
  end if;
  if (select count(distinct x) from unnest(v_textos) x) <> v_n then
    raise exception 'alternativas repetidas' using errcode = '23514';
  end if;
  if not (new.gabarito = any (v_letras)) then
    raise exception 'gabarito % não é uma das alternativas', new.gabarito using errcode = '23514';
  end if;
  new.hash_conteudo := md5(public.normalizar_texto(new.enunciado));
  if new.status = 'aprovada' and new.aprovada_em is null then new.aprovada_em := now(); end if;
  if new.status in ('contestada', 'retirada') and new.retirada_em is null then new.retirada_em := now(); end if;
  return new;
end $$;
create trigger questoes_validar before insert or update of alternativas, gabarito, formato, enunciado, status
  on public.questoes for each row execute function public.tg_validar_questao();

-- Contestada é definitivo: não volta para o estoque (decisão D12 do André).
create function public.tg_contestada_definitiva() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'contestada' and new.status <> 'contestada' then
    raise exception 'questão contestada sai do estoque definitivamente' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger questoes_contestada_definitiva before update of status on public.questoes
  for each row execute function public.tg_contestada_definitiva();

-- Excluir um material retira as questões GERADAS que citavam esse material
-- (a referência deixaria de existir). Reprocessar NÃO retira: a citação
-- guarda material, página e texto literal, que continuam válidos.
create function public.tg_material_excluido() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.questoes q set status = 'retirada'
   where q.origem = 'gerada' and q.status = 'aprovada'
     and exists (select 1 from public.questao_citacoes c where c.questao_id = q.id and c.material_id = old.id);
  return old;
end $$;
create trigger materiais_excluido before delete on public.materiais
  for each row execute function public.tg_material_excluido();

-- --------------------------------------------------------- gamificação
-- Todo perfil novo ganha a linha de progresso (zerada).
create function public.tg_perfil_cria_progresso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.progresso_usuario (usuario_id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger perfis_cria_progresso after insert on public.perfis
  for each row execute function public.tg_perfil_cria_progresso();
revoke all on function public.tg_perfil_cria_progresso() from public, anon, authenticated;

-- ---------------------------------------------- validação da configuração
-- O admin edita configuracoes pela tela. Um valor inválido (fuso inexistente, divisor zero,
-- XP que estoura smallint) quebraria TODA resposta, então é recusado na escrita.
create function public.tg_configuracoes_validar() returns trigger
language plpgsql set search_path = '' as $$
declare k text; v jsonb;
begin
  if new.chave = 'fuso_estudo' then
    if jsonb_typeof(new.valor) <> 'string' or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = new.valor #>> '{}') then
      raise exception 'fuso_estudo inválido (use um nome IANA, ex.: America/Sao_Paulo)' using errcode = '22023';
    end if;
  elsif new.chave = 'gamificacao' then
    if jsonb_typeof(new.valor) <> 'object' then raise exception 'gamificacao deve ser um objeto' using errcode = '22023'; end if;
    for k, v in select * from jsonb_each(new.valor) loop
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]+$' then
        raise exception 'gamificacao.%: precisa ser inteiro >= 0', k using errcode = '22023';
      end if;
      if k in ('xp_acerto', 'xp_treino', 'xp_meta') and (v #>> '{}')::int > 1000 then
        raise exception 'gamificacao.%: máximo 1000', k using errcode = '22023';
      end if;
      if k in ('xp_base_nivel', 'protecao_a_cada_dias', 'meta_padrao', 'limite_novas_padrao') and (v #>> '{}')::int < 1 then
        raise exception 'gamificacao.%: mínimo 1', k using errcode = '22023';
      end if;
      if k = 'protecoes_max' and (v #>> '{}')::int > 10 then
        raise exception 'gamificacao.protecoes_max: máximo 10' using errcode = '22023';
      end if;
    end loop;
  elsif new.chave = 'trechos_minimos_para_gerar' then
    if jsonb_typeof(new.valor) <> 'number' or (new.valor #>> '{}') !~ '^[0-9]+$' or (new.valor #>> '{}')::int < 1 then
      raise exception 'trechos_minimos_para_gerar: inteiro >= 1' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger configuracoes_validar before insert or update on public.configuracoes
  for each row execute function public.tg_configuracoes_validar();
revoke all on function public.tg_configuracoes_validar() from public, anon, authenticated;
