-- =====================================================================
-- 000100 — Extensões e tipos
-- pgvector fica no schema "extensions" (recomendação do Supabase).
-- pg_cron, pg_net e Vault são ligados na migração 000800 (jobs).
-- =====================================================================
create extension if not exists vector with schema extensions;

create type public.papel_usuario   as enum ('admin', 'estudante');
create type public.tipo_material   as enum ('prova_anterior', 'gabarito_oficial', 'livro', 'apostila', 'legislacao', 'edital', 'outro');
create type public.status_ingestao as enum ('enviado', 'extraindo', 'ocr_pendente', 'fatiamento_pendente', 'embeddings_pendentes', 'pronto', 'erro');
create type public.origem_texto    as enum ('pdf_texto', 'ocr_ia', 'ocr_local', 'manual');
create type public.formato_questao as enum ('multipla_escolha', 'certo_errado');
create type public.origem_questao  as enum ('gerada', 'oficial');
-- em_revisao: questão oficial extraída por IA aguardando o admin conferir.
create type public.status_questao  as enum ('em_revisao', 'aprovada', 'contestada', 'retirada');
create type public.etapa_pipeline  as enum ('recuperacao', 'gerador', 'respondedor', 'auditor', 'verificacao', 'ocr', 'embedding', 'estruturacao');
create type public.status_tarefa   as enum ('pendente', 'em_andamento', 'aguardando_cota', 'concluida', 'descartada', 'falhou');
create type public.tipo_lote       as enum ('precarga', 'reposicao', 'manual');
create type public.status_lote     as enum ('aberto', 'concluido', 'cancelado');
create type public.modo_resposta   as enum ('nova', 'refazer', 'prova_real');
