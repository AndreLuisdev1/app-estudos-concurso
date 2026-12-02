-- =====================================================================
-- 000500 — RLS e privilégios
-- Princípio: nada para anon; authenticated só enxerga se estiver em
-- perfis (lista branca); escrita direta só onde a tela precisa (materiais,
-- edital pelo admin); o resto passa por RPC. service_role (Edge Functions)
-- ignora RLS e é o único que executa as funções do pipeline.
-- =====================================================================

-- ---------------------------------------------------- privilégios base
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
-- O EXECUTE padrão para PUBLIC em funções só sai com default privilege GLOBAL
-- (sem "in schema"), conforme a doc do ALTER DEFAULT PRIVILEGES.
alter default privileges for role postgres revoke execute on functions from public;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- leitura para membros (filtrada por RLS)
grant select on public.provas, public.perfis, public.assuntos, public.materiais, public.materiais_assuntos,
                public.paginas_material, public.trechos, public.questoes, public.questao_citacoes,
                public.respostas, public.contestacoes, public.configuracoes,
                public.lotes_geracao, public.tarefas_geracao, public.provedores_modelo, public.uso_provedor,
                public.execucoes_modelo, public.progresso_usuario, public.conquistas, public.conquistas_usuario
  to authenticated;
-- escrita direta permitida (também filtrada por RLS)
grant insert, update, delete on public.materiais, public.materiais_assuntos to authenticated;
grant insert, update, delete on public.provas, public.assuntos to authenticated;          -- só admin via RLS
grant update (status, enunciado, alternativas, assunto_id) on public.questoes to authenticated;  -- admin revisa oficiais (RLS)
grant update (nome, prova_atual_id) on public.perfis to authenticated;
grant update (valor) on public.configuracoes to authenticated;                              -- só admin via RLS
grant update (ativo, prioridade, limite_rpm, limite_rpd, limite_tpd, margem_seguranca) on public.provedores_modelo to authenticated;

-- RPCs do app
grant execute on function
  public.eh_membro(), public.eh_admin(),
  public.assuntos_folha(uuid), public.ancestral_no_nivel(uuid, int),
  public.estoque_por_assunto(uuid),
  public.desempenho_por_assunto(uuid, int, timestamptz), public.evolucao_desempenho(uuid, text, uuid),
  public.assuntos_mais_fracos(uuid, int, int), public.resumo_estudo(uuid),
  public.fuso_estudo(), public.dia_local(timestamptz), public.inicio_dia_local(date), public.cfg_gamificacao(),
  public.nivel_do_xp(int, int), public.prova_atual(), public.restantes_novas(uuid),
  public.progresso_efetivo(), public.estado_do_dia(), public.definir_meta_diaria(int),
  public.ativar_prova(uuid), public.importar_edital(uuid, jsonb), public.estado_onboarding(uuid),
  public.proximas_questoes(uuid, int, text, uuid),
  public.registrar_resposta(uuid, text, uuid, int, public.modo_resposta, timestamptz),
  public.contestar_questao(uuid, text),
  public.salvar_paginas(uuid, jsonb, int), public.finalizar_extracao(uuid), public.reprocessar_material(uuid, text),
  public.normalizar_texto(text), public.verificar_citacao(uuid, int, text)
to authenticated;
-- gatilhos não precisam de EXECUTE do chamador; funções do pipeline: só service_role.

-- --------------------------------------------------------------- RLS
alter table public.provas             enable row level security;
alter table public.perfis             enable row level security;
alter table public.assuntos           enable row level security;
alter table public.materiais          enable row level security;
alter table public.materiais_assuntos enable row level security;
alter table public.paginas_material   enable row level security;
alter table public.trechos            enable row level security;
alter table public.questoes           enable row level security;
alter table public.questao_citacoes   enable row level security;
alter table public.lotes_geracao      enable row level security;
alter table public.tarefas_geracao    enable row level security;
alter table public.provedores_modelo  enable row level security;
alter table public.uso_provedor       enable row level security;
alter table public.execucoes_modelo   enable row level security;
alter table public.respostas          enable row level security;
alter table public.contestacoes       enable row level security;
alter table public.configuracoes      enable row level security;
alter table public.progresso_usuario  enable row level security;
alter table public.conquistas         enable row level security;
alter table public.conquistas_usuario enable row level security;

-- leitura geral para membros
create policy membros_leem on public.provas             for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.assuntos           for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.materiais          for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.materiais_assuntos for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.paginas_material   for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.trechos            for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.questao_citacoes   for select to authenticated using ((select public.eh_membro()));
create policy membros_leem on public.configuracoes      for select to authenticated using ((select public.eh_membro()));
-- questões em revisão (oficiais extraídas por IA) só o admin vê
create policy membros_leem on public.questoes for select to authenticated
  using ((select public.eh_membro()) and (status <> 'em_revisao' or (select public.eh_admin())));

create policy membros_leem on public.conquistas        for select to authenticated using ((select public.eh_membro()));

-- gamificação: cada um lê só o próprio progresso; escrita apenas via registrar_resposta/definir_meta_diaria
create policy proprio on public.progresso_usuario  for select to authenticated using (usuario_id = (select auth.uid()));
create policy proprias on public.conquistas_usuario for select to authenticated using (usuario_id = (select auth.uid()));

-- operação do pipeline: só admin lê
create policy admin_le on public.lotes_geracao     for select to authenticated using ((select public.eh_admin()));
create policy admin_le on public.tarefas_geracao   for select to authenticated using ((select public.eh_admin()));
create policy admin_le on public.provedores_modelo for select to authenticated using ((select public.eh_admin()));
create policy admin_le on public.uso_provedor      for select to authenticated using ((select public.eh_admin()));
create policy admin_le on public.execucoes_modelo  for select to authenticated using ((select public.eh_admin()));
create policy admin_altera on public.provedores_modelo for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy admin_altera on public.configuracoes for update to authenticated
  using ((select public.eh_admin())) with check ((select public.eh_admin()));

-- perfis: cada um vê/edita o próprio; admin vê todos
create policy perfil_le on public.perfis for select to authenticated
  using (id = (select auth.uid()) or (select public.eh_admin()));
create policy perfil_edita_proprio on public.perfis for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- edital (provas/assuntos): admin escreve
create policy admin_escreve on public.provas for insert to authenticated with check ((select public.eh_admin()));
create policy admin_altera  on public.provas for update to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy admin_exclui  on public.provas for delete to authenticated using ((select public.eh_admin()));
create policy admin_escreve on public.assuntos for insert to authenticated with check ((select public.eh_admin()));
create policy admin_altera  on public.assuntos for update to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy admin_exclui  on public.assuntos for delete to authenticated using ((select public.eh_admin()));

-- questões: admin aprova/retira oficiais em revisão (coluna status apenas)
create policy admin_revisa on public.questoes for update to authenticated
  using ((select public.eh_admin()) and origem = 'oficial')
  with check ((select public.eh_admin()) and origem = 'oficial' and status in ('aprovada', 'retirada', 'em_revisao'));

-- materiais: Julia e André fazem CRUD (requisito da aba Materiais)
create policy membros_criam on public.materiais for insert to authenticated
  with check ((select public.eh_membro()) and criado_por = (select auth.uid()) and status = 'enviado');
create policy membros_alteram on public.materiais for update to authenticated
  using ((select public.eh_membro())) with check ((select public.eh_membro()));
create policy membros_excluem on public.materiais for delete to authenticated using ((select public.eh_membro()));
create policy membros_escrevem on public.materiais_assuntos for all to authenticated
  using ((select public.eh_membro())) with check ((select public.eh_membro()));

-- respostas e contestações: só as próprias (escrita via RPC)
create policy proprias on public.respostas    for select to authenticated using (usuario_id = (select auth.uid()));
create policy proprias on public.contestacoes for select to authenticated using (usuario_id = (select auth.uid()) or (select public.eh_admin()));

-- Colunas de materiais que o cliente NÃO pode mudar direto (status da
-- ingestão é do pipeline). Reforço via gatilho.
create function public.tg_material_colunas_protegidas() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- current_user = 'authenticated' só em escrita direta pela API; dentro das
  -- RPCs SECURITY DEFINER o current_user é o dono (postgres) e passa.
  if current_user = 'authenticated' then
    if new.status is distinct from old.status or new.tentativas is distinct from old.tentativas
       or new.bloqueado_ate is distinct from old.bloqueado_ate or new.prova_id is distinct from old.prova_id
       or new.criado_por is distinct from old.criado_por or new.erro is distinct from old.erro
       or new.questoes_extraidas_em is distinct from old.questoes_extraidas_em then
      raise exception 'coluna controlada pelo pipeline' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
create trigger materiais_colunas_protegidas before update on public.materiais
  for each row execute function public.tg_material_colunas_protegidas();

revoke all on function public.tg_material_colunas_protegidas() from public, anon, authenticated;
