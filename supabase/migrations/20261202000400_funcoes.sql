-- =====================================================================
-- 000400 — Funções (RPC)
-- Regras: search_path = '' e nomes qualificados; SECURITY DEFINER só onde
-- a função precisa escrever em tabela que o cliente não escreve direto, e
-- sempre conferindo eh_membro()/eh_admin(). Funções do pipeline são
-- executáveis apenas por service_role (Edge Functions).
-- =====================================================================

-- ------------------------------------------------------------ papéis
create function public.eh_membro() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfis p where p.id = (select auth.uid()))
$$;

create function public.eh_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.perfis p where p.id = (select auth.uid()) and p.papel = 'admin')
$$;

-- ------------------------------------------------ árvore de assuntos
-- Folhas ativas de uma prova (assunto ativo sem filho ativo).
create function public.assuntos_folha(p_prova uuid)
returns setof public.assuntos
language sql stable set search_path = '' as $$
  select a.* from public.assuntos a
   where a.prova_id = p_prova and a.ativo
     and not exists (select 1 from public.assuntos f where f.pai_id = a.id and f.ativo)
$$;

-- Ancestral de cada assunto no nível pedido (1 = raiz). Se o assunto está
-- acima do nível pedido, ele é o próprio ancestral.
create function public.ancestral_no_nivel(p_prova uuid, p_nivel int)
returns table (assunto_id uuid, ancestral_id uuid)
language sql stable set search_path = '' as $$
  with recursive caminho as (
    select a.id as assunto_id, a.id as atual_id, a.pai_id, 1 as passos, array[a.id] as trilha
      from public.assuntos a where a.prova_id = p_prova
    union all
    select c.assunto_id, p.id, p.pai_id, c.passos + 1, p.id || c.trilha
      from caminho c join public.assuntos p on p.id = c.pai_id
  ), completo as (
    select distinct on (assunto_id) assunto_id, trilha
      from caminho where pai_id is null order by assunto_id, passos desc
  )
  select assunto_id, trilha[least(p_nivel, array_length(trilha, 1))] from completo
$$;

-- ---------------------------------------------- estoque de questões
-- Aprovadas e ainda não respondidas por nenhuma estudante, por folha.
create function public.estoque_por_assunto(p_prova uuid)
returns table (assunto_id uuid, codigo text, nome text, peso numeric, estoque bigint, minimo integer, deficit bigint)
language sql stable security definer set search_path = '' as $$
  select f.id, f.codigo, f.nome, f.peso,
         count(q.id) as estoque,
         pr.estoque_minimo_por_assunto,
         greatest(pr.estoque_minimo_por_assunto - count(q.id), 0) as deficit
    from public.assuntos_folha(p_prova) f
    join public.provas pr on pr.id = p_prova
    left join public.questoes q
      on q.prova_id = p_prova and q.assunto_id = f.id and q.status = 'aprovada' and q.origem = 'gerada'
     and not exists (select 1 from public.respostas r join public.perfis u on u.id = r.usuario_id
                      where r.questao_id = q.id and u.papel = 'estudante')
   -- service_role (Edge) ou conexão direta sem JWT (pg_cron roda como postgres,
   -- sem claims); pela Data API anon/authenticated sempre têm claim de papel.
   where coalesce((select auth.role()), 'service_role') = 'service_role' or public.eh_membro()
   group by f.id, f.codigo, f.nome, f.peso, pr.estoque_minimo_por_assunto
$$;

-- ------------------------------------------------------ desempenho
-- Taxa suavizada (acertos+1)/(total+2): evita que 1/1 = 100% vire "forte".
create function public.desempenho_por_assunto(p_prova uuid, p_nivel int default 1, p_desde timestamptz default null)
returns table (assunto_id uuid, codigo text, nome text, total bigint, acertos bigint,
               taxa numeric, taxa_suavizada numeric, ultima_resposta timestamptz)
language sql stable set search_path = '' as $$
  with base as (
    select an.ancestral_id, r.correta, r.respondida_em
      from public.respostas r
      join public.questoes q on q.id = r.questao_id
      join public.ancestral_no_nivel(p_prova, p_nivel) an on an.assunto_id = q.assunto_id
     where r.usuario_id = (select auth.uid()) and q.prova_id = p_prova
       and (p_desde is null or r.respondida_em >= p_desde)
  )
  select a.id, a.codigo, a.nome,
         count(b.correta), count(b.correta) filter (where b.correta),
         round(count(b.correta) filter (where b.correta)::numeric / nullif(count(b.correta), 0), 4),
         round((count(b.correta) filter (where b.correta) + 1)::numeric / (count(b.correta) + 2), 4),
         max(b.respondida_em)
    from public.assuntos a
    join (select distinct ancestral_id from public.ancestral_no_nivel(p_prova, p_nivel)) n on n.ancestral_id = a.id
    left join base b on b.ancestral_id = a.id
   group by a.id, a.codigo, a.nome, a.ordem
   order by a.ordem, a.codigo
$$;

-- Evolução por dia/semana no fuso de São Paulo.
create function public.evolucao_desempenho(p_prova uuid, p_granularidade text default 'semana', p_assunto uuid default null)
returns table (periodo date, total bigint, acertos bigint, taxa numeric)
language sql stable set search_path = '' as $$
  with recursive sub as (
    select a.id from public.assuntos a where a.id = p_assunto
    union all
    select f.id from public.assuntos f join sub s on f.pai_id = s.id
  )
  select date_trunc(case when p_granularidade = 'dia' then 'day' else 'week' end,
                    r.respondida_em at time zone 'America/Sao_Paulo')::date as periodo,
         count(*), count(*) filter (where r.correta),
         round(count(*) filter (where r.correta)::numeric / count(*), 4)
    from public.respostas r join public.questoes q on q.id = r.questao_id
   where r.usuario_id = (select auth.uid()) and q.prova_id = p_prova
     and (p_assunto is null or q.assunto_id in (select id from sub))
   group by 1 order by 1
$$;

-- Assuntos-folha mais fracos (com amostra mínima), pelo limite inferior de
-- Wilson (95%): só aparece como "fraco" o que é fraco com alguma confiança.
create function public.assuntos_mais_fracos(p_prova uuid, p_min_respostas int default 5, p_limite int default 5)
returns table (assunto_id uuid, codigo text, nome text, total bigint, acertos bigint, taxa numeric, wilson_sup numeric)
language sql stable set search_path = '' as $$
  with s as (
    select f.id, f.codigo, f.nome, count(r.id)::numeric as n, count(r.id) filter (where r.correta)::numeric as k
      from public.assuntos_folha(p_prova) f
      join public.questoes q on q.assunto_id = f.id
      join public.respostas r on r.questao_id = q.id and r.usuario_id = (select auth.uid())
     group by f.id, f.codigo, f.nome
  )
  select id, codigo, nome, n::bigint, k::bigint, round(k / n, 4),
         -- limite SUPERIOR de Wilson: ordenar por ele mostra os assuntos cuja
         -- taxa é baixa mesmo no cenário otimista.
         round(((k / n) + 1.9208 / n + 1.96 * sqrt((k / n) * (1 - k / n) / n + 0.9604 / (n * n))) / (1 + 3.8416 / n), 4)
    from s where n >= p_min_respostas
   order by 7 asc, n desc limit p_limite
$$;

-- ------------------------------------------------- estudo (Questões)
-- Ajudantes de data/configuração. O "dia" da estudante é o dia civil no fuso
-- de configuracoes.fuso_estudo (padrão America/Sao_Paulo), nunca o do servidor.
create function public.fuso_estudo() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.valor #>> '{}' from public.configuracoes c where c.chave = 'fuso_estudo'), 'America/Sao_Paulo')
$$;
create function public.dia_local(p_ts timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select (p_ts at time zone public.fuso_estudo())::date
$$;
create function public.inicio_dia_local(p_dia date) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select p_dia::timestamp at time zone public.fuso_estudo()
$$;
-- Parâmetros de gamificação: padrões embutidos + o que estiver em configuracoes.gamificacao.
create function public.cfg_gamificacao() returns jsonb
language sql stable security definer set search_path = '' as $$
  select '{"xp_acerto": 10, "xp_treino": 5, "xp_meta": 20, "xp_base_nivel": 100,
           "protecao_a_cada_dias": 7, "protecoes_max": 2, "meta_padrao": 20, "limite_novas_padrao": 20}'::jsonb
         || coalesce((select c.valor from public.configuracoes c where c.chave = 'gamificacao'), '{}'::jsonb)
$$;
-- Nível triangular: nível n começa em base*n*(n-1)/2 XP (1: 0, 2: base, 3: 3*base, 4: 6*base...).
create function public.nivel_do_xp(p_xp int, p_base int) returns int
language sql immutable parallel safe set search_path = '' as $$
  select floor((1 + sqrt(1 + 8 * p_xp::numeric / greatest(p_base, 1))) / 2)::int
$$;

-- Prova atual do usuário: a escolhida no perfil ou, se não houver, a prova ativa mais recente.
-- NULL em banco vazio (sem prova cadastrada) — a interface mostra o estado vazio/onboarding.
create function public.prova_atual() returns uuid
language sql stable set search_path = '' as $$
  select coalesce((select p.prova_atual_id from public.perfis p where p.id = (select auth.uid())),
                  (select pr.id from public.provas pr where pr.ativa order by pr.criado_em desc limit 1))
$$;

-- Quantas questões NOVAS (nova + prova_real) ainda cabem hoje na prova (teto provas.limite_novas_dia).
create function public.restantes_novas(p_prova uuid) returns int
language sql stable set search_path = '' as $$
  select coalesce((
    select greatest(pr.limite_novas_dia - (
             select count(*) from public.respostas r join public.questoes x on x.id = r.questao_id
              where r.usuario_id = (select auth.uid()) and x.prova_id = pr.id and r.modo in ('nova', 'prova_real')
                and r.respondida_em >= public.inicio_dia_local(public.dia_local(now()))
                and r.respondida_em <  public.inicio_dia_local(public.dia_local(now()) + 1)), 0)
      from public.provas pr where pr.id = p_prova), 0)::int
$$;

-- Retorna questões para responder. Inclui gabarito/justificativa para o
-- modo offline (uso pessoal; decisão consciente, ver DESENHO §11).
-- modo: 'novas' (nunca respondidas, priorizando assuntos fracos),
--       'treino' (revisão das que errou na última tentativa),
--       'prova_real' (oficiais). 'novas' e 'prova_real' respeitam o teto diário.
create function public.proximas_questoes(p_prova uuid, p_n int default 10, p_modo text default 'novas', p_assunto uuid default null)
returns table (id uuid, assunto_id uuid, assunto_nome text, origem public.origem_questao, formato public.formato_questao,
               enunciado text, alternativas jsonb, gabarito text, justificativa text, ano smallint, numero_original integer,
               citacoes jsonb)
language plpgsql stable set search_path = '' as $$
declare v_n int := least(greatest(p_n, 1), 100);
begin
  if p_modo not in ('novas', 'treino', 'prova_real') then
    raise exception 'modo inválido: %', p_modo using errcode = '22023';
  end if;
  if p_modo <> 'treino' then v_n := least(v_n, public.restantes_novas(p_prova)); end if;
  return query
  with recursive sub as (
    select a.id from public.assuntos a where a.id = p_assunto
    union all select f.id from public.assuntos f join sub s on f.pai_id = s.id
  ), taxa as (
    select q.assunto_id, (count(*) filter (where r.correta) + 1)::numeric / (count(*) + 2) as t
      from public.respostas r join public.questoes q on q.id = r.questao_id
     where r.usuario_id = (select auth.uid()) and q.prova_id = p_prova group by q.assunto_id
  ), ultima as (
    select distinct on (r.questao_id) r.questao_id, r.correta
      from public.respostas r where r.usuario_id = (select auth.uid())
     order by r.questao_id, r.respondida_em desc, r.id desc
  )
  select q.id, q.assunto_id, a.nome, q.origem, q.formato, q.enunciado, q.alternativas, q.gabarito, q.justificativa,
         q.ano, q.numero_original,
         coalesce((select jsonb_agg(jsonb_build_object('material', m.titulo, 'pagina', c.pagina, 'citacao', c.citacao)
                                    order by c.id)
                     from public.questao_citacoes c left join public.materiais m on m.id = c.material_id
                    where c.questao_id = q.id and c.papel = 'gerador' and c.verificada), '[]'::jsonb)
    from public.questoes q
    left join public.assuntos a on a.id = q.assunto_id
    left join taxa tx on tx.assunto_id = q.assunto_id
    left join ultima u on u.questao_id = q.id
   where q.prova_id = p_prova and q.status = 'aprovada'
     and (p_assunto is null or q.assunto_id in (select s.id from sub s))
     and case p_modo
           when 'novas'      then u.questao_id is null
           when 'treino'     then u.correta = false
           when 'prova_real' then q.origem = 'oficial' and u.questao_id is null
         end
   order by coalesce(tx.t, 0.5) asc, random()
   limit v_n;
end $$;

-- ----------------------------------------------------- gamificação
-- Estado "efetivo" do usuário logado hoje (sequência considera dias perdidos e proteções).
--   garantida_hoje: meta de hoje cumprida | em_risco: cumpriu até ontem | protegida: faltou dia(s) mas as
--   proteções cobrem se cumprir a meta hoje | perdida: faltou além das proteções (zera ao cumprir) | sem_sequencia.
create function public.progresso_efetivo()
returns table (xp_total int, nivel int, xp_nivel_atual int, xp_proximo_nivel int, sequencia int, maior_sequencia int,
               sequencia_status text, protecoes int, meta_cumprida_hoje boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid()); v_cfg jsonb := public.cfg_gamificacao(); v_base int;
  v_xp int; v_seq int; v_maior int; v_ult date; v_prot int; v_hoje date := public.dia_local(now());
  v_n int; v_status text; v_seq_ef int; v_falt int;
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  v_base := (v_cfg ->> 'xp_base_nivel')::int;
  select coalesce(p.xp_total, 0), coalesce(p.sequencia_atual, 0), coalesce(p.maior_sequencia, 0), p.ultimo_dia_meta, coalesce(p.protecoes, 0)
    into v_xp, v_seq, v_maior, v_ult, v_prot
    from (select 1) x left join public.progresso_usuario p on p.usuario_id = v_uid;
  if v_ult is null or v_seq = 0 then v_status := 'sem_sequencia'; v_seq_ef := 0;
  elsif v_ult >= v_hoje then v_status := 'garantida_hoje'; v_seq_ef := v_seq;
  else
    v_falt := v_hoje - 1 - v_ult;   -- dias inteiros sem meta antes de hoje
    if v_falt = 0 then v_status := 'em_risco'; v_seq_ef := v_seq;
    elsif v_falt <= v_prot then v_status := 'protegida'; v_seq_ef := v_seq;
    else v_status := 'perdida'; v_seq_ef := 0; end if;
  end if;
  v_n := public.nivel_do_xp(v_xp, v_base);
  return query select v_xp, v_n, v_xp - v_base * v_n * (v_n - 1) / 2, v_base * v_n, v_seq_ef, v_maior, v_status, v_prot,
                      coalesce(v_ult >= v_hoje, false);
end $$;

-- Conquistas por regra em dados (tabela conquistas): concede as que passaram a valer.
create function public.avaliar_conquistas(p_uid uuid) returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_base int := (public.cfg_gamificacao() ->> 'xp_base_nivel')::int; v_novas text[];
begin
  with p as (select * from public.progresso_usuario where usuario_id = p_uid),
  n as (
    insert into public.conquistas_usuario (usuario_id, codigo)
    select p_uid, c.codigo from public.conquistas c cross join p
     where case c.metrica when 'respostas' then p.respostas_total when 'acertos' then p.acertos_total
                          when 'treino_acertos' then p.treino_acertos when 'metas' then p.metas_cumpridas
                          when 'maior_sequencia' then p.maior_sequencia
                          when 'nivel' then public.nivel_do_xp(p.xp_total, v_base) end >= c.valor_minimo
    on conflict do nothing returning codigo)
  select coalesce(array_agg(n.codigo order by n.codigo), '{}') into v_novas from n;
  return v_novas;
end $$;

-- Tela inicial / lembrete dentro do app (sem push). Funciona com banco vazio (prova_id nulo, zeros).
create function public.estado_do_dia()
returns table (prova_id uuid, dia date, meta int, respondidas_hoje int, novas_hoje int, limite_novas int, restantes_novas int,
               meta_cumprida boolean, sequencia int, maior_sequencia int, sequencia_status text, protecoes int,
               xp_total int, nivel int, xp_nivel_atual int, xp_proximo_nivel int, treino_pendentes int, lembrete text)
language plpgsql stable set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid()); v_cfg jsonb := public.cfg_gamificacao(); v_prova uuid := public.prova_atual();
  v_pr public.provas%rowtype; v_dia date := public.dia_local(now()); v_ini timestamptz; v_fim timestamptz;
  v_meta int; v_limite int; v_resp int; v_novas int; v_treino int; v_e record;
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into v_pr from public.provas pr where pr.id = v_prova;
  v_ini := public.inicio_dia_local(v_dia); v_fim := public.inicio_dia_local(v_dia + 1);
  v_meta := coalesce((select p.meta_diaria from public.progresso_usuario p where p.usuario_id = v_uid),
                     v_pr.meta_questoes_dia, (v_cfg ->> 'meta_padrao')::int);
  v_limite := coalesce(v_pr.limite_novas_dia, (v_cfg ->> 'limite_novas_padrao')::int);
  select count(*)::int into v_resp from public.respostas r
   where r.usuario_id = v_uid and r.respondida_em >= v_ini and r.respondida_em < v_fim;
  select count(*)::int into v_novas from public.respostas r join public.questoes q on q.id = r.questao_id
   where r.usuario_id = v_uid and q.prova_id = v_prova and r.modo in ('nova', 'prova_real')
     and r.respondida_em >= v_ini and r.respondida_em < v_fim;
  select count(*)::int into v_treino from (
    select distinct on (r.questao_id) r.correta from public.respostas r join public.questoes q on q.id = r.questao_id
     where r.usuario_id = v_uid and q.prova_id = v_prova and q.status = 'aprovada'
     order by r.questao_id, r.respondida_em desc, r.id desc) u where not u.correta;
  select * into v_e from public.progresso_efetivo();
  return query select v_prova, v_dia, v_meta, v_resp, v_novas, v_limite, greatest(v_limite - v_novas, 0),
    v_e.meta_cumprida_hoje, v_e.sequencia, v_e.maior_sequencia, v_e.sequencia_status, v_e.protecoes,
    v_e.xp_total, v_e.nivel, v_e.xp_nivel_atual, v_e.xp_proximo_nivel, v_treino,
    case when v_e.meta_cumprida_hoje then 'meta_cumprida'
         when v_limite - v_novas <= 0 and v_treino > 0 then 'faca_treino'
         when v_e.sequencia > 0 then 'meta_pendente'
         else 'comece_hoje' end;
end $$;

create function public.definir_meta_diaria(p_meta int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_meta is not null and p_meta not between 1 and 100 then raise exception 'meta fora de 1..100' using errcode = '22023'; end if;
  insert into public.progresso_usuario (usuario_id, meta_diaria) values ((select auth.uid()), p_meta)
  on conflict (usuario_id) do update set meta_diaria = excluded.meta_diaria, atualizado_em = now();
end $$;

-- Resumo geral (totais). Sequência, meta e XP vêm de estado_do_dia().
create function public.resumo_estudo(p_prova uuid)
returns table (respondidas bigint, acertos bigint, taxa numeric, estoque_disponivel bigint)
language sql stable set search_path = '' as $$
  select count(r.id), count(r.id) filter (where r.correta),
         round(count(r.id) filter (where r.correta)::numeric / nullif(count(r.id), 0), 4),
         (select count(*) from public.questoes q where q.prova_id = p_prova and q.status = 'aprovada'
             and not exists (select 1 from public.respostas x where x.questao_id = q.id and x.usuario_id = (select auth.uid())))
    from public.respostas r join public.questoes q on q.id = r.questao_id
   where r.usuario_id = (select auth.uid()) and q.prova_id = p_prova
$$;

-- Registra resposta; correção, modo, teto diário, XP, sequência e conquistas são calculados no servidor.
-- Idempotente por id_cliente (o PWA gera o uuid e pode reenviar após ficar offline).
-- Modo efetivo: já respondeu antes => 'refazer' (treino); senão 'prova_real' (se oficial e pedido) ou 'nova'.
-- Teto: acima de provas.limite_novas_dia respostas novas no dia => erro 'limite_diario_atingido' (SQLSTATE DL001);
-- o cliente descarta essa resposta e mostra o aviso. Sem XP/teto para questão já contestada/retirada.
create function public.registrar_resposta(p_questao uuid, p_alternativa text, p_id_cliente uuid,
                                          p_tempo_ms int default null, p_modo public.modo_resposta default 'nova',
                                          p_respondida_em timestamptz default null)
returns table (correta boolean, gabarito text, modo public.modo_resposta, xp_ganho int, xp_total int, nivel int,
               meta_cumprida_hoje boolean, sequencia int, protecoes int, conquistas text[])
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid()); v_cfg jsonb := public.cfg_gamificacao();
  v_q public.questoes%rowtype; v_pr public.provas%rowtype; v_p public.progresso_usuario%rowtype;
  v_quando timestamptz := coalesce(p_respondida_em, now());
  v_dia date; v_ini timestamptz; v_fim timestamptz; v_alt text := upper(p_alternativa);
  v_certa boolean; v_modo public.modo_resposta; v_ja boolean; v_xp int := 0; v_valida boolean;
  v_total_dia int; v_novas int; v_meta int; v_meta_agora boolean := false;
  v_seq int; v_prot int; v_falt int; v_resp_id bigint; v_conq text[];
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if exists (select 1 from public.respostas r where r.id_cliente = p_id_cliente and r.usuario_id = v_uid) then
    return query select r.correta, q.gabarito, r.modo, r.xp_ganho::int, e.xp_total, e.nivel, e.meta_cumprida_hoje, e.sequencia, e.protecoes, '{}'::text[]
                   from public.respostas r join public.questoes q on q.id = r.questao_id cross join public.progresso_efetivo() e
                  where r.id_cliente = p_id_cliente;
    return;
  end if;
  select * into v_q from public.questoes q where q.id = p_questao;
  if not found or v_q.status not in ('aprovada', 'contestada', 'retirada') then
    raise exception 'questão indisponível' using errcode = 'P0002';
  end if;
  if v_quando > now() + interval '5 minutes' or v_quando < now() - interval '30 days' then
    raise exception 'data da resposta fora da janela aceita' using errcode = '22023';
  end if;
  v_valida := v_q.status = 'aprovada';
  select * into v_pr from public.provas pr where pr.id = v_q.prova_id;
  -- trava a linha de progresso: serializa respostas simultâneas do mesmo usuário (2 abas/aparelhos)
  insert into public.progresso_usuario (usuario_id) values (v_uid) on conflict do nothing;
  select * into v_p from public.progresso_usuario p where p.usuario_id = v_uid for update;

  v_dia := public.dia_local(v_quando); v_ini := public.inicio_dia_local(v_dia); v_fim := public.inicio_dia_local(v_dia + 1);
  v_ja := exists (select 1 from public.respostas r where r.usuario_id = v_uid and r.questao_id = p_questao);
  v_modo := case when v_ja then 'refazer'
                 when p_modo = 'prova_real' and v_q.origem = 'oficial' then 'prova_real' else 'nova' end;
  if v_valida and v_modo in ('nova', 'prova_real') then
    select count(*)::int into v_novas from public.respostas r join public.questoes x on x.id = r.questao_id
     where r.usuario_id = v_uid and x.prova_id = v_q.prova_id and r.modo in ('nova', 'prova_real')
       and r.respondida_em >= v_ini and r.respondida_em < v_fim;
    if v_novas >= v_pr.limite_novas_dia then
      raise exception 'limite_diario_atingido' using errcode = 'DL001',
        detail = format('limite de %s questões novas por dia', v_pr.limite_novas_dia);
    end if;
  end if;

  v_certa := v_alt = v_q.gabarito;
  if v_valida and v_certa then
    v_xp := case when v_modo = 'refazer' then (v_cfg ->> 'xp_treino')::int else (v_cfg ->> 'xp_acerto')::int end;
  end if;
  insert into public.respostas (usuario_id, questao_id, alternativa, correta, tempo_ms, modo, respondida_em, id_cliente, xp_ganho)
  values (v_uid, p_questao, v_alt, v_certa, p_tempo_ms, v_modo, v_quando, p_id_cliente, v_xp)
  returning id into v_resp_id;

  -- meta do dia (todas as respostas do dia contam, inclusive treino)
  select count(*)::int into v_total_dia from public.respostas r
   where r.usuario_id = v_uid and r.respondida_em >= v_ini and r.respondida_em < v_fim;
  v_meta := coalesce(v_p.meta_diaria, v_pr.meta_questoes_dia);
  v_seq := v_p.sequencia_atual; v_prot := v_p.protecoes;
  if v_total_dia >= v_meta and (v_p.ultimo_dia_meta is null or v_p.ultimo_dia_meta < v_dia) then
    v_meta_agora := true;
    v_xp := v_xp + (v_cfg ->> 'xp_meta')::int;
    if v_p.ultimo_dia_meta is null then v_seq := 1;
    else
      v_falt := v_dia - v_p.ultimo_dia_meta - 1;           -- dias inteiros sem meta entre o último cumprimento e este dia
      if v_falt = 0 then v_seq := v_p.sequencia_atual + 1;
      elsif v_falt <= v_p.protecoes then v_seq := v_p.sequencia_atual + 1; v_prot := v_p.protecoes - v_falt;  -- proteção cobre
      else v_seq := 1; end if;                             -- perdeu a sequência
    end if;
    if v_seq % (v_cfg ->> 'protecao_a_cada_dias')::int = 0 then
      v_prot := least(v_prot + 1, (v_cfg ->> 'protecoes_max')::int);
    end if;
    update public.respostas r set xp_ganho = v_xp where r.id = v_resp_id;
  end if;

  update public.progresso_usuario p set
    xp_total = p.xp_total + v_xp,
    respostas_total = p.respostas_total + 1,
    acertos_total = p.acertos_total + (v_valida and v_certa)::int,
    treino_acertos = p.treino_acertos + (v_valida and v_certa and v_modo = 'refazer')::int,
    metas_cumpridas = p.metas_cumpridas + v_meta_agora::int,
    sequencia_atual = v_seq, maior_sequencia = greatest(p.maior_sequencia, v_seq),
    ultimo_dia_meta = case when v_meta_agora then v_dia else p.ultimo_dia_meta end,
    protecoes = v_prot, atualizado_em = now()
   where p.usuario_id = v_uid;
  v_conq := public.avaliar_conquistas(v_uid);
  return query select v_certa, v_q.gabarito, v_modo, v_xp, e.xp_total, e.nivel, e.meta_cumprida_hoje, e.sequencia, e.protecoes, v_conq
                 from public.progresso_efetivo() e;
end $$;

-- Contestar: remove a questão do estoque para sempre (sem fila de revisão).
create function public.contestar_questao(p_questao uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  insert into public.contestacoes (questao_id, usuario_id, motivo)
  values (p_questao, (select auth.uid()), left(p_motivo, 2000))
  on conflict (questao_id) do nothing;
  update public.questoes set status = 'contestada' where id = p_questao and status <> 'contestada';
  if not found and not exists (select 1 from public.questoes where id = p_questao) then
    raise exception 'questão inexistente' using errcode = 'P0002';
  end if;
end $$;

-- -------------------------------------------------------- Materiais
-- O navegador extrai o texto (pdf.js) e envia as páginas em blocos.
-- p_paginas: [{"pagina":1,"texto":"...","precisa_ocr":false}, ...]
create function public.salvar_paginas(p_material uuid, p_paginas jsonb, p_total_paginas int default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if not exists (select 1 from public.materiais where id = p_material and status in ('enviado', 'extraindo', 'erro')) then
    raise exception 'material inexistente ou fora da etapa de extração' using errcode = '22023';
  end if;
  insert into public.paginas_material (material_id, pagina, texto, origem, precisa_ocr)
  select p_material, (e ->> 'pagina')::int, coalesce(e ->> 'texto', ''), 'pdf_texto', coalesce((e ->> 'precisa_ocr')::boolean, false)
    from jsonb_array_elements(p_paginas) e
  on conflict (material_id, pagina) do update
     set texto = excluded.texto, origem = excluded.origem, precisa_ocr = excluded.precisa_ocr;
  get diagnostics v_n = row_count;
  update public.materiais set status = 'extraindo', erro = null,
         total_paginas = coalesce(p_total_paginas, total_paginas) where id = p_material;
  return v_n;
end $$;

create function public.finalizar_extracao(p_material uuid)
returns public.status_ingestao language plpgsql security definer set search_path = '' as $$
declare v_status public.status_ingestao; v_m public.materiais%rowtype;
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into v_m from public.materiais where id = p_material for update;
  if v_m.total_paginas is null
     or (select count(*) from public.paginas_material where material_id = p_material) <> v_m.total_paginas then
    raise exception 'extração incompleta: páginas salvas diferem do total' using errcode = '22023';
  end if;
  v_status := case when exists (select 1 from public.paginas_material where material_id = p_material and precisa_ocr)
                   then 'ocr_pendente' else 'fatiamento_pendente' end;
  update public.materiais set status = v_status where id = p_material;
  return v_status;
end $$;

-- Reprocessar: 'fatiamento' refaz trechos+embeddings a partir do texto;
-- 'extracao' apaga também as páginas (o app extrai de novo do PDF).
create function public.reprocessar_material(p_material uuid, p_desde text default 'fatiamento')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if p_desde not in ('fatiamento', 'extracao') then raise exception 'etapa inválida' using errcode = '22023'; end if;
  delete from public.trechos where material_id = p_material;
  if p_desde = 'extracao' then
    delete from public.paginas_material where material_id = p_material;
    update public.materiais set status = 'enviado', erro = null, tentativas = 0, bloqueado_ate = null where id = p_material;
  else
    update public.materiais set status = 'fatiamento_pendente', erro = null, tentativas = 0, bloqueado_ate = null where id = p_material;
  end if;
  if not found then raise exception 'material inexistente' using errcode = 'P0002'; end if;
end $$;

-- ================================================= PIPELINE (service_role)

-- Busca híbrida (vetor + texto) com Reciprocal Rank Fusion, padrão da doc
-- do Supabase "Hybrid search". k_rrf = 50.
create function public.buscar_trechos(p_prova uuid, p_embedding extensions.halfvec(1024), p_texto text,
                                      p_k int default 8, p_tipos public.tipo_material[] default null,
                                      p_excluir_materiais uuid[] default null)
returns table (id bigint, material_id uuid, material_titulo text, tipo public.tipo_material,
               pagina_inicio int, pagina_fim int, texto text, score double precision)
language sql stable set search_path = '' as $$
  with vet as (
    select t.id, row_number() over (order by t.embedding operator(extensions.<=>) p_embedding) as pos
      from public.trechos t join public.materiais m on m.id = t.material_id
     where t.prova_id = p_prova and t.embedding is not null and m.status = 'pronto'
       and (p_tipos is null or m.tipo = any (p_tipos))
       and (p_excluir_materiais is null or not (m.id = any (p_excluir_materiais)))
     order by t.embedding operator(extensions.<=>) p_embedding
     limit p_k * 4
  ), txt as (
    select t.id, row_number() over (order by ts_rank_cd(t.fts, websearch_to_tsquery('portuguese'::regconfig, p_texto)) desc) as pos
      from public.trechos t join public.materiais m on m.id = t.material_id
     where t.prova_id = p_prova and m.status = 'pronto'
       and t.fts @@ websearch_to_tsquery('portuguese'::regconfig, p_texto)
       and (p_tipos is null or m.tipo = any (p_tipos))
       and (p_excluir_materiais is null or not (m.id = any (p_excluir_materiais)))
     order by ts_rank_cd(t.fts, websearch_to_tsquery('portuguese'::regconfig, p_texto)) desc
     limit p_k * 4
  ), fusao as (
    select coalesce(v.id, x.id) as id,
           coalesce(1.0 / (50 + v.pos), 0.0) + coalesce(1.0 / (50 + x.pos), 0.0) as score
      from vet v full join txt x on x.id = v.id
  )
  select t.id, t.material_id, m.titulo, m.tipo, t.pagina_inicio, t.pagina_fim, t.texto, f.score
    from fusao f join public.trechos t on t.id = f.id join public.materiais m on m.id = t.material_id
   order by f.score desc limit p_k
$$;

-- Verificação de citação POR CÓDIGO: o texto citado (normalizado) precisa
-- aparecer literalmente na página indicada ou nas vizinhas (trechos podem
-- cruzar a quebra de página). Mínimo de 20 caracteres.
create function public.verificar_citacao(p_material uuid, p_pagina int, p_citacao text)
returns boolean language sql stable set search_path = '' as $$
  select length(public.normalizar_texto(p_citacao)) >= 20 and exists (
    select 1 from (
      select string_agg(pm.texto, E'\n' order by pm.pagina) as texto
        from public.paginas_material pm
       where pm.material_id = p_material and pm.pagina between p_pagina - 1 and p_pagina + 1
    ) j
    where strpos(public.normalizar_texto(j.texto), public.normalizar_texto(p_citacao)) > 0
  )
$$;

-- ------------------------------------------------------- cotas
-- Dia da cota no fuso do provedor (Gemini: America/Los_Angeles; Groq,
-- OpenRouter, Cloudflare: UTC).
create function public.dia_da_cota(p_modelo text) returns date
language sql stable set search_path = '' as $$
  select (now() at time zone pm.fuso_reset)::date from public.provedores_modelo pm where pm.id = p_modelo
$$;

-- Reserva atômica: incrementa o uso só se couber em RPD/TPD (com margem)
-- e RPM. Retorna false se não couber ou se o modelo estiver bloqueado.
create function public.reservar_cota(p_modelo text, p_tokens_estimados int)
returns boolean language plpgsql set search_path = '' as $$
declare v_pm public.provedores_modelo%rowtype; v_u public.uso_provedor%rowtype; v_dia date;
begin
  select * into v_pm from public.provedores_modelo where id = p_modelo;
  if not found or not v_pm.ativo or not v_pm.uso_producao_permitido then return false; end if;
  v_dia := (now() at time zone v_pm.fuso_reset)::date;
  insert into public.uso_provedor (provedor_modelo_id, dia) values (p_modelo, v_dia) on conflict do nothing;
  select * into v_u from public.uso_provedor where provedor_modelo_id = p_modelo and dia = v_dia for update;
  if v_u.bloqueado_ate is not null and v_u.bloqueado_ate > now() then return false; end if;
  if v_pm.limite_rpd is not null and v_u.requisicoes + 1 > floor(v_pm.limite_rpd * v_pm.margem_seguranca) then return false; end if;
  if v_pm.limite_tpd is not null and v_u.tokens + p_tokens_estimados > floor(v_pm.limite_tpd * v_pm.margem_seguranca) then return false; end if;
  if v_pm.limite_rpm is not null and (select count(*) from public.execucoes_modelo e
       where e.provedor_modelo_id = p_modelo and e.criado_em > now() - interval '1 minute') >= v_pm.limite_rpm then
    return false;
  end if;
  update public.uso_provedor set requisicoes = requisicoes + 1, tokens = tokens + greatest(p_tokens_estimados, 0)
   where provedor_modelo_id = p_modelo and dia = v_dia;
  return true;
end $$;

-- Ajusta tokens reais após a chamada e registra a execução.
create function public.registrar_execucao(p_modelo text, p_etapa public.etapa_pipeline, p_tokens_estimados int,
                                          p_tokens_entrada int, p_tokens_saida int, p_latencia_ms int,
                                          p_http_status int, p_sucesso boolean, p_erro text default null,
                                          p_tarefa bigint default null, p_material uuid default null,
                                          p_bloquear_ate timestamptz default null)
returns void language plpgsql set search_path = '' as $$
declare v_dia date := public.dia_da_cota(p_modelo);
begin
  update public.uso_provedor
     set tokens = greatest(tokens + coalesce(p_tokens_entrada, 0) + coalesce(p_tokens_saida, 0) - greatest(p_tokens_estimados, 0), 0),
         bloqueado_ate = coalesce(p_bloquear_ate, bloqueado_ate)
   where provedor_modelo_id = p_modelo and dia = v_dia;
  insert into public.execucoes_modelo (tarefa_id, material_id, etapa, provedor_modelo_id, tokens_entrada, tokens_saida,
                                       latencia_ms, http_status, sucesso, erro)
  values (p_tarefa, p_material, p_etapa, p_modelo, p_tokens_entrada, p_tokens_saida, p_latencia_ms, p_http_status, p_sucesso, left(p_erro, 2000));
end $$;

-- Escolhe o modelo de maior prioridade para a etapa, ativo, não bloqueado,
-- com cota no dia e, se possível, de família diferente das já usadas.
create function public.escolher_modelo(p_etapa public.etapa_pipeline, p_evitar_familias text[] default '{}',
                                       p_tokens_estimados int default 0)
returns table (id text, provedor text, modelo text, familia text)
language sql stable set search_path = '' as $$
  select pm.id, pm.provedor, pm.modelo, pm.familia
    from public.provedores_modelo pm
    left join public.uso_provedor u on u.provedor_modelo_id = pm.id and u.dia = (now() at time zone pm.fuso_reset)::date
   where pm.ativo and pm.uso_producao_permitido and p_etapa = any (pm.papeis)
     and (u.bloqueado_ate is null or u.bloqueado_ate <= now())
     and (pm.limite_rpd is null or coalesce(u.requisicoes, 0) + 1 <= floor(pm.limite_rpd * pm.margem_seguranca))
     and (pm.limite_tpd is null or coalesce(u.tokens, 0) + p_tokens_estimados <= floor(pm.limite_tpd * pm.margem_seguranca))
   order by (pm.familia = any (p_evitar_familias)) asc, pm.prioridade asc
   limit 1
$$;

-- ------------------------------------------------------ lotes/tarefas
-- Abre um lote de N (padrão provas.tamanho_lote = 20) se não houver lote
-- aberto e existir déficit de estoque. Distribui as tarefas entre as folhas
-- com déficit, priorizando: maior déficit, assunto mais fraco da estudante,
-- maior peso no edital. Tipo 'precarga' enquanto a estudante não respondeu nada.
create function public.abrir_lote_se_necessario(p_prova uuid)
returns uuid language plpgsql set search_path = '' as $$
declare v_pr public.provas%rowtype; v_lote uuid; v_tipo public.tipo_lote; v_deficit bigint; v_min int;
begin
  select * into v_pr from public.provas where id = p_prova and ativa and geracao_ativa;
  if not found then return null; end if;
  if exists (select 1 from public.lotes_geracao where prova_id = p_prova and status = 'aberto') then return null; end if;
  -- Sem material pronto não há o que gerar: não abre lote (evita queimar cota e tentativas à toa).
  v_min := greatest(coalesce((select (c.valor #>> '{}')::int from public.configuracoes c where c.chave = 'trechos_minimos_para_gerar'), 1), 1);
  if (select count(*) from (select 1 from public.trechos t where t.prova_id = p_prova and t.embedding is not null limit v_min) x) < v_min then
    return null;
  end if;
  select coalesce(sum(deficit), 0) into v_deficit from public.estoque_por_assunto(p_prova);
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

create function public.criar_tarefas_do_lote(p_lote uuid, p_qtd int)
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
  ), vagas as (       -- uma linha por unidade de déficit ainda não coberta
    select e.assunto_id, e.peso, coalesce(tx.t, 0.5) as t, gs.i
      from public.estoque_por_assunto(v_prova) e
      left join pendentes p on p.assunto_id = e.assunto_id
      left join taxa tx on tx.assunto_id = e.assunto_id
      cross join lateral generate_series(1, (e.deficit - coalesce(p.n, 0))::int) gs(i)
     where e.deficit - coalesce(p.n, 0) > 0
  )
  insert into public.tarefas_geracao (lote_id, prova_id, assunto_id)
  select p_lote, v_prova, v.assunto_id from vagas v
   order by v.i asc, v.t asc, v.peso desc nulls last, random()   -- round-robin entre assuntos
   limit p_qtd;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Reivindica a próxima tarefa (lease). Tarefa 'em_andamento' com lease
-- vencido é retomada da última etapa salva (retomada após timeout).
create function public.reivindicar_tarefa(p_lease_segundos int default 170)
returns setof public.tarefas_geracao language plpgsql set search_path = '' as $$
begin
  return query
  update public.tarefas_geracao t
     set status = 'em_andamento', bloqueada_ate = now() + make_interval(secs => p_lease_segundos), tentativas = t.tentativas + 1
   where t.id = (
     select x.id from public.tarefas_geracao x
       join public.lotes_geracao l on l.id = x.lote_id and l.status = 'aberto'
      where x.proxima_execucao_em <= now()
        and (x.status in ('pendente', 'aguardando_cota')
             or (x.status = 'em_andamento' and x.bloqueada_ate < now()))
      order by x.proxima_execucao_em, x.id
      for update of x skip locked limit 1)
  returning t.*;
end $$;

create function public.salvar_etapa(p_tarefa bigint, p_proxima_etapa public.etapa_pipeline, p_estado jsonb)
returns void language sql set search_path = '' as $$
  update public.tarefas_geracao set etapa = p_proxima_etapa, estado = estado || p_estado, erro = null
   where id = p_tarefa
$$;

-- Sem cota/429: devolve à fila para depois (não conta como descarte).
create function public.adiar_tarefa(p_tarefa bigint, p_ate timestamptz, p_motivo text)
returns void language sql set search_path = '' as $$
  update public.tarefas_geracao
     set status = 'aguardando_cota', proxima_execucao_em = p_ate, bloqueada_ate = null,
         tentativas = greatest(tentativas - 1, 0), erro = left(p_motivo, 2000)
   where id = p_tarefa
$$;

-- Fecha o lote quando atinge o alvo ou esgota as tentativas; senão repõe
-- a tarefa descartada com uma nova.
create function public.fechar_ou_repor(p_lote uuid)
returns void language plpgsql set search_path = '' as $$
declare v_l public.lotes_geracao%rowtype; v_vivas int;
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
    perform public.criar_tarefas_do_lote(p_lote, least(v_l.alvo_aprovadas - v_l.aprovadas - v_vivas,
                                                       v_l.max_tentativas - v_l.tentativas - v_vivas));
  end if;
end $$;

create function public.descartar_tarefa(p_tarefa bigint, p_motivo text, p_falha boolean default false)
returns void language plpgsql set search_path = '' as $$
declare v_lote uuid;
begin
  update public.tarefas_geracao
     set status = case when p_falha then 'falhou'::public.status_tarefa else 'descartada'::public.status_tarefa end,
         motivo_descarte = left(p_motivo, 2000), bloqueada_ate = null
   where id = p_tarefa and status = 'em_andamento' returning lote_id into v_lote;
  if v_lote is null then return; end if;
  update public.lotes_geracao set tentativas = tentativas + 1 where id = v_lote;
  perform public.fechar_ou_repor(v_lote);
end $$;

-- Publica a questão aprovada: grava questão + citações verificadas.
-- p_questao: {"enunciado","alternativas":[{letra,texto}],"gabarito","justificativa"}
-- p_citacoes: [{"trecho_id","material_id","pagina","citacao","papel"}]
-- Revalida TODAS as citações por código; se alguma falhar, descarta.
create function public.publicar_questao(p_tarefa bigint, p_questao jsonb, p_citacoes jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare v_t public.tarefas_geracao%rowtype; v_pr public.provas%rowtype; v_id uuid; v_c jsonb;
begin
  select * into v_t from public.tarefas_geracao where id = p_tarefa and status = 'em_andamento' for update;
  if not found then raise exception 'tarefa % não está em andamento', p_tarefa using errcode = '22023'; end if;
  select * into v_pr from public.provas where id = v_t.prova_id;
  if jsonb_array_length(coalesce(p_citacoes, '[]')) = 0
     or not exists (select 1 from jsonb_array_elements(p_citacoes) c where c ->> 'papel' = 'gerador') then
    perform public.descartar_tarefa(p_tarefa, 'sem citações do gerador'); return null;
  end if;
  for v_c in select * from jsonb_array_elements(p_citacoes) loop
    if not public.verificar_citacao((v_c ->> 'material_id')::uuid, (v_c ->> 'pagina')::int, v_c ->> 'citacao') then
      perform public.descartar_tarefa(p_tarefa, 'citação não encontrada no material'); return null;
    end if;
  end loop;
  begin
    insert into public.questoes (prova_id, assunto_id, origem, formato, enunciado, alternativas, gabarito, justificativa,
                                 status, lote_id, hash_conteudo)
    values (v_t.prova_id, v_t.assunto_id, 'gerada', v_pr.formato, p_questao ->> 'enunciado', p_questao -> 'alternativas',
            upper(p_questao ->> 'gabarito'), p_questao ->> 'justificativa', 'aprovada', v_t.lote_id, 'tmp')
    returning id into v_id;
  exception
    when unique_violation then perform public.descartar_tarefa(p_tarefa, 'questão duplicada'); return null;
    when check_violation  then perform public.descartar_tarefa(p_tarefa, 'questão inválida: ' || sqlerrm); return null;
  end;
  insert into public.questao_citacoes (questao_id, trecho_id, material_id, pagina, citacao, papel, verificada)
  select v_id, (c ->> 'trecho_id')::bigint, (c ->> 'material_id')::uuid, (c ->> 'pagina')::int, c ->> 'citacao', c ->> 'papel', true
    from jsonb_array_elements(p_citacoes) c;
  update public.tarefas_geracao set status = 'concluida', etapa = 'verificacao', questao_id = v_id, bloqueada_ate = null
   where id = p_tarefa;
  update public.lotes_geracao set aprovadas = aprovadas + 1, tentativas = tentativas + 1 where id = v_t.lote_id;
  perform public.fechar_ou_repor(v_t.lote_id);
  return v_id;
end $$;

-- ------------------------------------------------- ingestão (worker)
create function public.reivindicar_material(p_status public.status_ingestao, p_lease_segundos int default 170)
returns setof public.materiais language plpgsql set search_path = '' as $$
begin
  return query
  update public.materiais m set bloqueado_ate = now() + make_interval(secs => p_lease_segundos), tentativas = m.tentativas + 1
   where m.id = (select x.id from public.materiais x
                  where x.status = p_status and (x.bloqueado_ate is null or x.bloqueado_ate < now()) and x.tentativas < 20
                  order by x.atualizado_em for update skip locked limit 1)
  returning m.*;
end $$;

create function public.salvar_texto_ocr(p_material uuid, p_pagina int, p_texto text, p_origem public.origem_texto default 'ocr_ia')
returns void language plpgsql set search_path = '' as $$
begin
  update public.paginas_material set texto = coalesce(p_texto, ''), origem = p_origem, precisa_ocr = false
   where material_id = p_material and pagina = p_pagina;
  if not exists (select 1 from public.paginas_material where material_id = p_material and precisa_ocr) then
    update public.materiais set status = 'fatiamento_pendente', bloqueado_ate = null, tentativas = 0
     where id = p_material and status = 'ocr_pendente';
  end if;
end $$;

-- p_trechos: [{"ordem","pagina_inicio","pagina_fim","texto","tokens_aprox"}] — substitui todos.
create function public.salvar_trechos(p_material uuid, p_trechos jsonb)
returns integer language plpgsql set search_path = '' as $$
declare v_prova uuid; v_n int;
begin
  select prova_id into v_prova from public.materiais where id = p_material for update;
  delete from public.trechos where material_id = p_material;
  insert into public.trechos (prova_id, material_id, ordem, pagina_inicio, pagina_fim, texto, tokens_aprox)
  select v_prova, p_material, (e ->> 'ordem')::int, (e ->> 'pagina_inicio')::int, (e ->> 'pagina_fim')::int,
         e ->> 'texto', (e ->> 'tokens_aprox')::int
    from jsonb_array_elements(p_trechos) e;
  get diagnostics v_n = row_count;
  update public.materiais set status = 'embeddings_pendentes', bloqueado_ate = null, tentativas = 0 where id = p_material;
  return v_n;
end $$;

-- p_vetores: [{"id":123,"embedding":"[0.1, ...]"}]
create function public.salvar_embeddings(p_material uuid, p_modelo text, p_vetores jsonb)
returns integer language plpgsql set search_path = '' as $$
declare v_n int;
begin
  update public.trechos t set embedding = (e ->> 'embedding')::extensions.halfvec(1024), modelo_embedding = p_modelo
    from jsonb_array_elements(p_vetores) e
   where t.id = (e ->> 'id')::bigint and t.material_id = p_material;
  get diagnostics v_n = row_count;
  if not exists (select 1 from public.trechos where material_id = p_material and embedding is null) then
    update public.materiais set status = 'pronto', bloqueado_ate = null, tentativas = 0, erro = null where id = p_material;
  end if;
  return v_n;
end $$;

create function public.marcar_erro_material(p_material uuid, p_erro text)
returns void language sql set search_path = '' as $$
  update public.materiais set status = 'erro', erro = left(p_erro, 2000), bloqueado_ate = null where id = p_material
$$;

-- Questões oficiais estruturadas por IA a partir do caderno (prova anterior).
-- p_questoes: [{"numero":1,"enunciado","alternativas":[{letra,texto}],"assunto_codigo":"3.1"}]
-- O GABARITO vem de materiais.gabarito_oficial (casado por número, por código);
-- 'X' = anulada => entra como 'retirada'. Tudo entra 'em_revisao' para o admin
-- conferir. Questões sem gabarito correspondente são ignoradas.
create function public.inserir_questoes_oficiais(p_material uuid, p_questoes jsonb)
returns integer language plpgsql set search_path = '' as $$
declare v_m public.materiais%rowtype; v_pr public.provas%rowtype; v_q jsonb; v_gab text; v_n int := 0;
begin
  select * into v_m from public.materiais where id = p_material and tipo = 'prova_anterior' for update;
  if not found or v_m.gabarito_oficial is null then raise exception 'material sem gabarito oficial' using errcode = '22023'; end if;
  select * into v_pr from public.provas where id = v_m.prova_id;
  for v_q in select * from jsonb_array_elements(p_questoes) loop
    v_gab := upper(v_m.gabarito_oficial ->> (v_q ->> 'numero'));
    continue when v_gab is null;
    begin
      insert into public.questoes (prova_id, assunto_id, origem, formato, enunciado, alternativas, gabarito, status,
                                   material_id, numero_original, ano, hash_conteudo)
      values (v_m.prova_id,
              (select a.id from public.assuntos a where a.prova_id = v_m.prova_id and a.codigo = v_q ->> 'assunto_codigo'),
              'oficial', v_pr.formato, v_q ->> 'enunciado', v_q -> 'alternativas',
              case when v_gab = 'X' then 'A' else v_gab end,
              case when v_gab = 'X' then 'retirada'::public.status_questao else 'em_revisao'::public.status_questao end,
              p_material, (v_q ->> 'numero')::int, v_m.ano, 'tmp');
      v_n := v_n + 1;
    exception when unique_violation or check_violation then
      null;  -- duplicada ou malformada: fica de fora (aparece no relatório da tela de revisão)
    end;
  end loop;
  update public.materiais set questoes_extraidas_em = now(), bloqueado_ate = null where id = p_material;
  return v_n;
end $$;

-- Exemplos de estilo (few-shot): questões OFICIAIS aprovadas, preferindo a
-- mesma folha, depois o mesmo ramo do edital, depois qualquer uma da prova.
create function public.exemplos_estilo(p_prova uuid, p_assunto uuid, p_n int default 3)
returns table (enunciado text, alternativas jsonb, gabarito text, proximidade int)
language sql stable set search_path = '' as $$
  with raiz as (
    select r.ancestral_id from public.ancestral_no_nivel(p_prova, 1) r where r.assunto_id = p_assunto
  ), mesmo_ramo as (
    select r.assunto_id from public.ancestral_no_nivel(p_prova, 1) r where r.ancestral_id = (select ancestral_id from raiz)
  )
  select q.enunciado, q.alternativas, q.gabarito,
         case when q.assunto_id = p_assunto then 0 when q.assunto_id in (select assunto_id from mesmo_ramo) then 1 else 2 end
    from public.questoes q
   where q.prova_id = p_prova and q.origem = 'oficial' and q.status = 'aprovada'
     and (q.material_id is null or exists (select 1 from public.materiais m where m.id = q.material_id and m.estilo_referencia))
   order by 4, random() limit greatest(p_n, 0)
$$;

-- Limpeza diária de logs.
create function public.limpar_logs() returns void language sql set search_path = '' as $$
  delete from public.execucoes_modelo where criado_em < now() - interval '90 days';
  delete from public.uso_provedor where dia < current_date - 60;
  delete from public.tarefas_geracao t using public.lotes_geracao l
   where l.id = t.lote_id and l.status <> 'aberto' and l.concluido_em < now() - interval '30 days'
     and t.status in ('descartada', 'falhou');
$$;

-- ------------------------------------------- onboarding do curador
-- Banco vazio é um estado normal: nada aqui falha sem prova/materiais.
-- Ativa a prova para todos os usuários (a Julia e o André passam a estudar/curar esta prova).
create function public.ativar_prova(p_prova uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'apenas admin' using errcode = '42501'; end if;
  update public.provas set ativa = true where id = p_prova;
  if not found then raise exception 'prova inexistente' using errcode = 'P0002'; end if;
  update public.perfis set prova_atual_id = p_prova;
end $$;

-- Importa/atualiza a árvore do edital (idempotente por código). Formato (ver exemplos/edital-importacao.exemplo.json):
--   [{"codigo":"3","nome":"...","peso":null,"filhos":[{"codigo":"3.1","nome":"..."}]}, ...]
-- Regras: código do filho começa com "<código do pai>."; não apaga assuntos que ficaram fora do JSON.
create function public.importar_edital(p_prova uuid, p_assuntos jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not public.eh_admin() then raise exception 'apenas admin' using errcode = '42501'; end if;
  if not exists (select 1 from public.provas where id = p_prova) then raise exception 'prova inexistente' using errcode = 'P0002'; end if;
  if p_assuntos is null or jsonb_typeof(p_assuntos) <> 'array' or jsonb_array_length(p_assuntos) = 0 then
    raise exception 'edital deve ser uma lista não vazia de assuntos' using errcode = '22023';
  end if;
  drop table if exists pg_temp._edital;
  create temporary table pg_temp._edital on commit drop as
  with recursive nos as (
    select null::text as pai, e.no as no, e.ord::int as ord from jsonb_array_elements(p_assuntos) with ordinality e(no, ord)
    union all
    select n.no ->> 'codigo', f.no, f.ord::int
      from nos n cross join lateral jsonb_array_elements(coalesce(n.no -> 'filhos', '[]'::jsonb)) with ordinality f(no, ord)
  )
  select n.no ->> 'codigo' as codigo, n.pai, n.no ->> 'nome' as nome, n.no ->> 'descricao' as descricao,
         nullif(n.no ->> 'peso', '')::numeric as peso, n.ord as ordem
    from nos n;
  if exists (select 1 from pg_temp._edital where codigo is null or nome is null) then
    raise exception 'todo assunto precisa de codigo e nome' using errcode = '22023';
  end if;
  if exists (select 1 from pg_temp._edital group by codigo having count(*) > 1) then
    raise exception 'códigos de assunto repetidos no edital' using errcode = '22023';
  end if;
  if exists (select 1 from pg_temp._edital where pai is not null and codigo not like pai || '.%') then
    raise exception 'o código de um subassunto deve começar com o código do pai e um ponto (ex.: 3.1 dentro de 3)' using errcode = '22023';
  end if;
  -- 1) cria/atualiza sem pai; 2) liga os pais (FK composta (prova_id, pai_id) já garante a mesma prova)
  insert into public.assuntos (prova_id, codigo, nome, descricao, peso, ordem)
  select p_prova, e.codigo, e.nome, e.descricao, e.peso, e.ordem from pg_temp._edital e
  on conflict (prova_id, codigo) do update
    set nome = excluded.nome, descricao = excluded.descricao, peso = excluded.peso, ordem = excluded.ordem, ativo = true;
  get diagnostics v_n = row_count;
  update public.assuntos a set pai_id = pa.id
    from pg_temp._edital e join public.assuntos pa on pa.prova_id = p_prova and pa.codigo = e.pai
   where a.prova_id = p_prova and a.codigo = e.codigo and e.pai is not null and a.pai_id is distinct from pa.id;
  update public.assuntos a set pai_id = null
    from pg_temp._edital e where a.prova_id = p_prova and a.codigo = e.codigo and e.pai is null and a.pai_id is not null;
  return v_n;
end $$;

-- Painel do onboarding (admin) e dos estados vazios (estudante). p_prova nulo = prova atual.
-- proximo_passo: criar_prova | importar_edital | enviar_materiais | aguardar_ingestao | corrigir_materiais
--                | aguardar_precarga | pronto
create function public.estado_onboarding(p_prova uuid default null)
returns table (prova_id uuid, nome text, tem_prova boolean, folhas int, materiais int, materiais_prontos int, materiais_com_erro int,
               tem_trechos boolean, provas_anteriores int, oficiais_em_revisao int, estoque_gerado int, deficit_estoque int,
               geracao_ativa boolean, proximo_passo text)
language plpgsql stable set search_path = '' as $$
declare
  v_id uuid := coalesce(p_prova, public.prova_atual()); v_pr public.provas%rowtype;
  v_folhas int := 0; v_mat int := 0; v_ok int := 0; v_err int := 0; v_trechos boolean := false; v_ant int := 0;
  v_rev int := 0; v_est int := 0; v_def int := 0; v_passo text;
begin
  if not public.eh_membro() then raise exception 'sem permissão' using errcode = '42501'; end if;
  select * into v_pr from public.provas pr where pr.id = v_id;
  if not found then
    return query select null::uuid, null::text, false, 0, 0, 0, 0, false, 0, 0, 0, 0, false, 'criar_prova'::text;
    return;
  end if;
  select count(*)::int into v_folhas from public.assuntos_folha(v_id);
  select count(*)::int, count(*) filter (where m.status = 'pronto')::int, count(*) filter (where m.status = 'erro')::int,
         count(*) filter (where m.tipo = 'prova_anterior')::int
    into v_mat, v_ok, v_err, v_ant from public.materiais m where m.prova_id = v_id;
  v_trechos := exists (select 1 from public.trechos t where t.prova_id = v_id and t.embedding is not null);
  select count(*) filter (where q.status = 'em_revisao')::int, count(*) filter (where q.status = 'aprovada' and q.origem = 'gerada')::int
    into v_rev, v_est from public.questoes q where q.prova_id = v_id;
  select coalesce(sum(e.deficit), 0)::int into v_def from public.estoque_por_assunto(v_id) e;
  v_passo := case
    when v_folhas = 0 then 'importar_edital'
    when v_mat = 0 then 'enviar_materiais'
    when v_ok = 0 and v_err > 0 and v_err = v_mat then 'corrigir_materiais'
    when v_ok = 0 then 'aguardar_ingestao'
    when v_def > 0 then 'aguardar_precarga'
    else 'pronto' end;
  return query select v_id, v_pr.nome, true, v_folhas, v_mat, v_ok, v_err, v_trechos, v_ant, v_rev, v_est, v_def,
                      (v_pr.ativa and v_pr.geracao_ativa), v_passo;
end $$;
