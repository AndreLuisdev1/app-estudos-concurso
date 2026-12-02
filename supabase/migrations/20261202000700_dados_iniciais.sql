-- =====================================================================
-- 000700 — Configuração inicial (provedores e parâmetros)
-- Limites: ver DESENHO §9 (fontes). Valores "observados" do Gemini são de
-- terceiros e DEVEM ser conferidos no AI Studio do projeto (a confirmar).
-- Ajustáveis pela tela de admin sem mudar código.
-- =====================================================================
insert into public.provedores_modelo
  (id, provedor, modelo, familia, papeis, prioridade, ativo, uso_producao_permitido,
   limite_rpm, limite_rpd, limite_tpd, fuso_reset, fonte_limites) values
  ('gemini:gemini-3.5-flash-lite', 'gemini', 'gemini-3.5-flash-lite', 'google',
   '{gerador,estruturacao,ocr}', 10, true, true, 15, 500, null, 'America/Los_Angeles',
   'Observado por terceiros (aifreeapi.com, imisofts.com, out/2026); Google não publica — a confirmar no AI Studio'),
  ('gemini:gemma-4', 'gemini', 'gemma-4 (ID exato a confirmar via ListModels)', 'google',
   '{ocr}', 5, false, true, 30, 14400, null, 'America/Los_Angeles',
   'Observado por terceiros (imisofts.com, out/2026); suporte a imagem e ID a confirmar — ativar após teste'),
  ('groq:openai/gpt-oss-120b', 'groq', 'openai/gpt-oss-120b', 'openai',
   '{respondedor,auditor}', 10, true, true, 30, 1000, 200000, 'UTC',
   'console.groq.com/docs/rate-limits (Free Plan, nov/2026); fuso do reset a confirmar'),
  ('groq:qwen/qwen3.8-27b', 'groq', 'qwen/qwen3.8-27b', 'alibaba',
   '{respondedor,auditor}', 20, true, true, 30, 1000, 200000, 'UTC',
   'console.groq.com/docs/rate-limits (Free Plan, nov/2026)'),
  ('groq:openai/gpt-oss-20b', 'groq', 'openai/gpt-oss-20b', 'openai',
   '{respondedor,auditor}', 40, true, true, 30, 1000, 200000, 'UTC',
   'console.groq.com/docs/rate-limits (Free Plan, nov/2026)'),
  ('openrouter:a-definir:free', 'openrouter', 'a-definir:free', 'a-definir',
   '{respondedor,auditor}', 60, false, true, 20, 50, null, 'UTC',
   'openrouter.ai/docs/api_reference/limits: 20 RPM, 50/dia sem compra de créditos; falhas contam'),
  ('zai:glm-4.7-flash', 'zai', 'glm-4.7-flash', 'zhipu',
   '{respondedor,auditor}', 30, false, true, null, null, null, 'UTC',
   'docs.z.ai/guides/overview/pricing: GLM-4.7-Flash grátis (entrada e saída); limite só por concorrência, visto no console — ativar após avaliação em pt-BR'),
  ('zai:glm-4.6v-flash', 'zai', 'glm-4.6v-flash', 'zhipu',
   '{ocr}', 15, false, true, null, null, null, 'UTC',
   'docs.z.ai pricing: GLM-4.6V-Flash (visão) grátis; ID exato e qualidade de OCR em pt-BR a confirmar'),
  ('cloudflare:@cf/baai/bge-m3', 'cloudflare', '@cf/baai/bge-m3', 'baai',
   '{embedding}', 10, true, true, null, null, 9300000, 'UTC',
   'developers.cloudflare.com/workers-ai/platform/pricing: 10.000 neurons/dia grátis; bge-m3 = 1.075 neurons/M tokens'),
  ('gemini:gemini-embedding-2', 'gemini', 'gemini-embedding-2', 'google',
   '{embedding}', 20, false, true, 100, 1000, null, 'America/Los_Angeles',
   'Observado por terceiros: 1.000 RPD, 100 RPM contados por texto do lote; alternativa — trocar exige reprocessar todos os trechos'),
  ('nvidia:nvidia/nemotron-3-ultra-550b-a55b', 'nvidia', 'nvidia/nemotron-3-ultra-550b-a55b', 'nvidia',
   '{respondedor,auditor}', 90, false, false, 40, null, null, 'UTC',
   'build.nvidia.com FAQ: ~40 RPM; Trial Terms: só teste/avaliação interna, não produção; prompts registrados — usar só no script de avaliação');

insert into public.configuracoes (chave, valor, descricao) values
  ('embedding_modelo_ativo', '"cloudflare:@cf/baai/bge-m3"', 'Modelo usado em TODOS os trechos; trocar = reprocessar'),
  ('trechos_por_questao',    '6',    'Trechos recuperados enviados ao gerador'),
  ('exemplos_few_shot',      '3',    'Questões oficiais usadas como exemplo de estilo'),
  ('pacote_offline',         '30',   'Questões baixadas para responder offline'),
  ('janela_execucao_seg',    '110',  'Tempo máximo de trabalho por invocação (limite Free: 150 s)'),
  ('tokens_estimados',       '{"gerador": 7000, "respondedor": 3500, "auditor": 4500, "ocr": 2500, "estruturacao": 6000}',
                                     'Reserva prévia de cota por chamada'),
  ('trecho_tokens_alvo',     '{"alvo": 350, "sobreposicao": 50}', 'Fatiamento'),
  ('trechos_minimos_para_gerar', '50', 'Mínimo de trechos com embedding para o cron abrir lotes (sem material, o cron não faz nada). Parâmetro de projeto; ajustável'),
  ('fuso_estudo',            '"America/Sao_Paulo"', 'Fuso do "dia" da estudante (meta diária, sequência, teto de questões novas)'),
  ('gamificacao',            '{"xp_acerto": 10, "xp_treino": 5, "xp_meta": 20, "xp_base_nivel": 100, "protecao_a_cada_dias": 7, "protecoes_max": 2, "meta_padrao": 20, "limite_novas_padrao": 20}',
                             'XP por acerto (novo/treino), bônus de meta, XP do nível 2 (níveis triangulares), proteção de sequência ganha a cada N dias (máx.), padrões sem prova. Valores de design, ajustáveis');

-- Catálogo de conquistas (regras em dados: metrica >= valor_minimo). Não são dados de prova nem pessoais.
insert into public.conquistas (codigo, nome, descricao, icone, metrica, valor_minimo, ordem) values
  ('primeira_resposta', 'Primeiro passo',      'Respondeu a primeira questão.',                  'footprints', 'respostas',       1,   10),
  ('meta_1',            'Meta cumprida',       'Cumpriu a meta diária pela primeira vez.',        'target',     'metas',           1,   20),
  ('metas_10',          'Dez metas',           'Cumpriu a meta diária em 10 dias.',               'medal',      'metas',           10,  30),
  ('sequencia_3',       'Sequência de 3 dias', 'Três dias seguidos cumprindo a meta.',            'flame',      'maior_sequencia', 3,   40),
  ('sequencia_7',       'Semana completa',     'Sete dias seguidos cumprindo a meta.',            'flame',      'maior_sequencia', 7,   50),
  ('sequencia_30',      'Mês de foco',         'Trinta dias seguidos cumprindo a meta.',          'flame',      'maior_sequencia', 30,  60),
  ('acertos_100',       '100 acertos',         'Acertou 100 questões.',                           'check',      'acertos',         100, 70),
  ('acertos_500',       '500 acertos',         'Acertou 500 questões.',                           'check',      'acertos',         500, 80),
  ('treino_20',         'Voltou e acertou',    'Acertou 20 questões no treino (revisão das erradas).', 'refresh', 'treino_acertos', 20,  90),
  ('nivel_5',           'Nível 5',             'Chegou ao nível 5.',                              'star',       'nivel',           5,   100);
