-- =====================================================================
-- 000200 — Tabelas
-- Convenções: uuid nas entidades editáveis, bigint identity nas de alto
-- volume; timestamptz sempre; textos em pt-BR; FKs compostas (prova_id, id)
-- garantem que assunto/material/questão pertencem à MESMA prova.
-- =====================================================================

-- ---------------------------------------------------------------- provas
create table public.provas (
  id                          uuid primary key default gen_random_uuid(),
  nome                        text not null check (length(trim(nome)) > 0),
  orgao                       text,
  banca                       text,
  cargo                       text,
  edital_ref                  text,
  data_prova                  date,                 -- a confirmar com o André
  formato                     public.formato_questao not null default 'multipla_escolha',
  num_alternativas            smallint not null default 5 check (num_alternativas between 2 and 6),
  questoes_na_prova           smallint check (questoes_na_prova > 0),
  estilo_banca                text not null default '',   -- notas de estilo injetadas no prompt do gerador
  estoque_minimo_por_assunto  integer not null default 10 check (estoque_minimo_por_assunto >= 0),
  tamanho_lote                integer not null default 20 check (tamanho_lote between 1 and 100),
  max_tentativas_por_lote     integer not null default 40 check (max_tentativas_por_lote >= 1),
  -- Gamificação/limite (P2, decidido): meta diária padrão e teto de questões NOVAS por dia.
  -- Ambos configuráveis pelo admin; a estudante pode trocar a própria meta (progresso_usuario.meta_diaria).
  meta_questoes_dia           integer not null default 20 check (meta_questoes_dia between 1 and 100),
  limite_novas_dia            integer not null default 20 check (limite_novas_dia between 1 and 200),
  geracao_ativa               boolean not null default true,
  ativa                       boolean not null default true,
  criado_em                   timestamptz not null default now(),
  atualizado_em               timestamptz not null default now(),
  constraint ce_tem_duas_alternativas check (formato <> 'certo_errado' or num_alternativas = 2),
  constraint lote_cabe_nas_tentativas check (max_tentativas_por_lote >= tamanho_lote)
);
comment on table public.provas is 'Concurso/prova alvo. Genérico: trocar de concurso = cadastrar outra prova e seus materiais.';

-- ---------------------------------------------------------------- perfis
-- Lista branca: só quem tem linha aqui usa o app (cadastro público desligado no Auth).
create table public.perfis (
  id             uuid primary key references auth.users (id) on delete cascade,
  nome           text not null,
  papel          public.papel_usuario not null default 'estudante',
  prova_atual_id uuid references public.provas (id) on delete set null,
  criado_em      timestamptz not null default now()
);

-- -------------------------------------------------------------- assuntos
create table public.assuntos (
  id        uuid primary key default gen_random_uuid(),
  prova_id  uuid not null references public.provas (id) on delete cascade,
  pai_id    uuid,
  codigo    text not null check (codigo ~ '^[0-9A-Za-z]+(\.[0-9A-Za-z]+)*$'),  -- ex.: 3, 3.2, 3.2.1
  nome      text not null check (length(trim(nome)) > 0),
  descricao text,
  peso      numeric(6,2) check (peso > 0),
  ordem     integer not null default 0,
  ativo     boolean not null default true,
  unique (prova_id, codigo),
  unique (prova_id, id),
  foreign key (prova_id, pai_id) references public.assuntos (prova_id, id) on delete cascade,
  check (pai_id is null or pai_id <> id)
);
comment on table public.assuntos is 'Árvore de assuntos do edital. Folha = assunto sem filhos ativos; estoque e gráficos usam as folhas.';

-- ------------------------------------------------------------- materiais
create table public.materiais (
  id            uuid primary key default gen_random_uuid(),
  prova_id      uuid not null references public.provas (id) on delete cascade,
  tipo          public.tipo_material not null,
  titulo        text not null check (length(trim(titulo)) > 0),
  autores       text,
  edicao        text,
  ano           smallint check (ano between 1900 and 2100),
  descricao     text,
  banca         text,                    -- banca/organizadora de origem (prova anterior, p.ex. 'Funcamp'); informativo
  -- Provas anteriores: as questões oficiais deste material servem de EXEMPLO DE ESTILO no gerador (few-shot).
  -- Estilo provisório (P6: cadernos da Funcamp) -> ao trocar de banca, desmarcar aqui e subir os cadernos da nova banca.
  estilo_referencia boolean not null default true,
  storage_path  text unique,             -- {prova_id}/{material_id}.pdf no bucket "materiais"
  sha256        text check (sha256 ~ '^[0-9a-f]{64}$'),
  tamanho_bytes bigint check (tamanho_bytes >= 0),
  total_paginas integer check (total_paginas >= 0),
  status        public.status_ingestao not null default 'enviado',
  erro          text,
  tentativas    integer not null default 0,
  bloqueado_ate timestamptz,             -- lease do worker de ingestão
  -- prova anterior: gabarito oficial digitado/colado pelo admin, ex.
  -- {"1":"A","2":"C","3":"X"} (X = anulada). Casado com as questões POR CÓDIGO.
  gabarito_oficial      jsonb check (gabarito_oficial is null or jsonb_typeof(gabarito_oficial) = 'object'),
  questoes_extraidas_em timestamptz,
  criado_por    uuid references public.perfis (id) on delete set null,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (prova_id, id),
  unique (prova_id, sha256)              -- evita subir o mesmo PDF duas vezes
);

create table public.materiais_assuntos (
  prova_id    uuid not null,
  material_id uuid not null,
  assunto_id  uuid not null,
  primary key (material_id, assunto_id),
  foreign key (prova_id, material_id) references public.materiais (prova_id, id) on delete cascade,
  foreign key (prova_id, assunto_id)  references public.assuntos  (prova_id, id) on delete cascade
);

-- Texto integral por página: base da citação verificável por código.
create table public.paginas_material (
  material_id uuid not null references public.materiais (id) on delete cascade,
  pagina      integer not null check (pagina >= 1),
  texto       text not null default '',
  origem      public.origem_texto not null,
  precisa_ocr boolean not null default false,
  primary key (material_id, pagina)
);

-- --------------------------------------------------------------- trechos
create table public.trechos (
  id               bigint generated always as identity primary key,
  prova_id         uuid not null,
  material_id      uuid not null,
  ordem            integer not null check (ordem >= 0),
  pagina_inicio    integer not null check (pagina_inicio >= 1),
  pagina_fim       integer not null,
  texto            text not null check (length(texto) > 0),
  tokens_aprox     integer check (tokens_aprox > 0),
  embedding        extensions.halfvec(1024),
  modelo_embedding text,
  fts              tsvector generated always as (to_tsvector('portuguese'::regconfig, texto)) stored,
  criado_em        timestamptz not null default now(),
  foreign key (prova_id, material_id) references public.materiais (prova_id, id) on delete cascade,
  unique (material_id, ordem),
  check (pagina_fim >= pagina_inicio),
  check ((embedding is null) = (modelo_embedding is null))
);
comment on column public.trechos.embedding is 'halfvec(1024): bge-m3 (Cloudflare Workers AI) ou Gemini Embedding 2 com output_dimensionality=1024. Nunca misturar modelos: trocar = reprocessar tudo.';

-- ---------------------------------------------------------- gamificação
-- Simples e barato: 1 linha por usuário + catálogo de conquistas. Tudo escrito
-- só por RPC (registrar_resposta); a estudante apenas lê o próprio progresso.
create table public.progresso_usuario (
  usuario_id        uuid primary key references public.perfis (id) on delete cascade,
  xp_total          integer not null default 0 check (xp_total >= 0),
  sequencia_atual   integer not null default 0 check (sequencia_atual >= 0),   -- dias seguidos com meta cumprida
  maior_sequencia   integer not null default 0 check (maior_sequencia >= 0),
  ultimo_dia_meta   date,                                                       -- último dia local em que a meta foi cumprida
  protecoes         integer not null default 0 check (protecoes between 0 and 10),
  meta_diaria       integer check (meta_diaria between 1 and 100),              -- null = usa provas.meta_questoes_dia
  respostas_total   integer not null default 0 check (respostas_total >= 0),
  acertos_total     integer not null default 0 check (acertos_total >= 0),
  treino_acertos    integer not null default 0 check (treino_acertos >= 0),
  metas_cumpridas   integer not null default 0 check (metas_cumpridas >= 0),
  atualizado_em     timestamptz not null default now()
);
comment on table public.progresso_usuario is 'XP, sequência (streak) com proteção, contadores para conquistas. Regras em registrar_resposta; parâmetros em configuracoes.gamificacao.';

create table public.conquistas (
  codigo        text primary key check (codigo ~ '^[a-z0-9_]+$'),
  nome          text not null,
  descricao     text not null,
  icone         text not null default 'trophy',
  metrica       text not null check (metrica in ('respostas', 'acertos', 'treino_acertos', 'metas', 'maior_sequencia', 'nivel')),
  valor_minimo  integer not null check (valor_minimo > 0),
  ordem         integer not null default 0
);

create table public.conquistas_usuario (
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  codigo     text not null references public.conquistas (codigo) on delete cascade,
  obtida_em  timestamptz not null default now(),
  primary key (usuario_id, codigo)
);

-- ------------------------------------------------------- lotes e tarefas
create table public.lotes_geracao (
  id             uuid primary key default gen_random_uuid(),
  prova_id       uuid not null references public.provas (id) on delete cascade,
  tipo           public.tipo_lote not null,
  alvo_aprovadas integer not null check (alvo_aprovadas > 0),
  max_tentativas integer not null check (max_tentativas >= alvo_aprovadas),
  aprovadas      integer not null default 0,
  tentativas     integer not null default 0,
  status         public.status_lote not null default 'aberto',
  criado_em      timestamptz not null default now(),
  concluido_em   timestamptz
);

-- ------------------------------------------------------------- questões
create table public.questoes (
  id              uuid primary key default gen_random_uuid(),
  prova_id        uuid not null references public.provas (id) on delete cascade,
  assunto_id      uuid,
  origem          public.origem_questao not null,
  formato         public.formato_questao not null default 'multipla_escolha',
  enunciado       text not null check (length(trim(enunciado)) > 0),
  alternativas    jsonb not null check (jsonb_typeof(alternativas) = 'array'),  -- [{"letra":"A","texto":"..."}]
  gabarito        text not null check (gabarito ~ '^[A-F]$'),
  justificativa   text not null default '',
  status          public.status_questao not null,
  material_id     uuid,              -- oficial: caderno de origem
  numero_original integer check (numero_original > 0),
  ano             smallint,
  lote_id         uuid references public.lotes_geracao (id) on delete set null,
  hash_conteudo   text not null,
  criado_em       timestamptz not null default now(),
  aprovada_em     timestamptz,
  retirada_em     timestamptz,
  unique (prova_id, hash_conteudo),
  foreign key (prova_id, assunto_id)  references public.assuntos  (prova_id, id) on delete set null (assunto_id),
  foreign key (prova_id, material_id) references public.materiais (prova_id, id) on delete set null (material_id),
  check (origem = 'oficial' or justificativa <> ''),
  check (status <> 'em_revisao' or origem = 'oficial')
);

create table public.questao_citacoes (
  id          bigint generated always as identity primary key,
  questao_id  uuid not null references public.questoes (id) on delete cascade,
  trecho_id   bigint references public.trechos (id) on delete set null,
  material_id uuid references public.materiais (id) on delete set null,
  pagina      integer check (pagina >= 1),
  citacao     text not null check (length(citacao) >= 20),
  papel       text not null check (papel in ('gerador', 'respondedor')),
  verificada  boolean not null default false,
  criado_em   timestamptz not null default now()
);

create table public.tarefas_geracao (
  id                  bigint generated always as identity primary key,
  lote_id             uuid not null references public.lotes_geracao (id) on delete cascade,
  prova_id            uuid not null references public.provas (id) on delete cascade,
  assunto_id          uuid not null,
  status              public.status_tarefa not null default 'pendente',
  etapa               public.etapa_pipeline not null default 'recuperacao',
  estado              jsonb not null default '{}'::jsonb,   -- checkpoints entre etapas
  questao_id          uuid references public.questoes (id) on delete set null,
  tentativas          integer not null default 0,
  proxima_execucao_em timestamptz not null default now(),
  bloqueada_ate       timestamptz,
  erro                text,
  motivo_descarte     text,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  foreign key (prova_id, assunto_id) references public.assuntos (prova_id, id) on delete cascade,
  check (etapa in ('recuperacao', 'gerador', 'respondedor', 'auditor', 'verificacao'))
);

-- ------------------------------------------------------- provedores LLM
create table public.provedores_modelo (
  id                     text primary key,           -- ex.: 'groq:openai/gpt-oss-120b'
  provedor               text not null check (provedor in ('gemini', 'groq', 'openrouter', 'cloudflare', 'zai', 'nvidia')),
  modelo                 text not null,
  familia                text not null,              -- google, openai, alibaba, zhipu, baai, nvidia...
  papeis                 public.etapa_pipeline[] not null,
  prioridade             integer not null default 100,  -- menor = preferido
  ativo                  boolean not null default true,
  uso_producao_permitido boolean not null default true,  -- false = termos só permitem teste/avaliação
  limite_rpm             integer check (limite_rpm > 0),
  limite_rpd             integer check (limite_rpd > 0),
  limite_tpd             integer check (limite_tpd > 0),
  margem_seguranca       numeric(3,2) not null default 0.90 check (margem_seguranca > 0 and margem_seguranca <= 1),
  fuso_reset             text not null default 'UTC',   -- dia da cota no fuso do provedor
  fonte_limites          text,
  unique (provedor, modelo),
  constraint producao_so_se_permitido check (not ativo or uso_producao_permitido)
);
comment on column public.provedores_modelo.uso_producao_permitido is 'NVIDIA build.nvidia.com: termos de trial só permitem teste/avaliação interna; fica sempre inativo no cron.';

create table public.uso_provedor (
  provedor_modelo_id text not null references public.provedores_modelo (id) on delete cascade,
  dia                date not null,
  requisicoes        integer not null default 0,
  tokens             integer not null default 0,
  bloqueado_ate      timestamptz,
  primary key (provedor_modelo_id, dia)
);

create table public.execucoes_modelo (
  id                 bigint generated always as identity primary key,
  tarefa_id          bigint references public.tarefas_geracao (id) on delete set null,
  material_id        uuid references public.materiais (id) on delete set null,
  etapa              public.etapa_pipeline not null,
  provedor_modelo_id text references public.provedores_modelo (id) on delete set null,
  tokens_entrada     integer,
  tokens_saida       integer,
  latencia_ms        integer,
  http_status        integer,
  sucesso            boolean not null,
  erro               text,
  criado_em          timestamptz not null default now()
);

-- ----------------------------------------------------- uso pela estudante
create table public.respostas (
  id            bigint generated always as identity primary key,
  usuario_id    uuid not null references public.perfis (id) on delete cascade,
  questao_id    uuid not null references public.questoes (id) on delete cascade,
  alternativa   text not null check (alternativa ~ '^[A-F]$'),
  correta       boolean not null,
  tempo_ms      integer check (tempo_ms between 0 and 3600000),
  modo          public.modo_resposta not null default 'nova',
  respondida_em timestamptz not null,
  id_cliente    uuid not null unique,      -- idempotência da sincronização offline
  xp_ganho      smallint not null default 0 check (xp_ganho >= 0),  -- XP concedido por esta resposta (reenvio devolve o mesmo)
  criado_em     timestamptz not null default now()
);

create table public.contestacoes (
  id         bigint generated always as identity primary key,
  questao_id uuid not null unique references public.questoes (id) on delete cascade,
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  motivo     text check (length(motivo) <= 2000),
  criado_em  timestamptz not null default now()
);

create table public.configuracoes (
  chave     text primary key,
  valor     jsonb not null,
  descricao text
);
