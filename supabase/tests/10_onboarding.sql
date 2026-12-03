-- Onboarding do curador: do banco vazio até "pronto", e o guarda do cron sem material.
begin;
\ir fixtures_base.psql
select plan(26);
\set prova '''00000000-0000-4000-8000-0000000000aa'''

select pg_temp.como('11111111-1111-4111-8111-111111111111');
select lives_ok($$ insert into public.provas (id, nome, banca, num_alternativas, estoque_minimo_por_assunto)
                   values ('00000000-0000-4000-8000-0000000000aa', 'Prova nova', 'Banca X', 5, 2) $$, 'admin cadastra a prova');
select is((select proximo_passo from public.estado_onboarding()), 'importar_edital', 'depois da prova: importar o edital');
select is(public.prova_atual(), '00000000-0000-4000-8000-0000000000aa'::uuid, 'sem prova escolhida, vale a ativa mais recente');

select is(public.importar_edital(:prova, '[
  {"codigo":"1","nome":"Fundamentos"},
  {"codigo":"3","nome":"Medicamentos","filhos":[{"codigo":"3.1","nome":"Cálculo"},{"codigo":"3.2","nome":"Infusão","filhos":[{"codigo":"3.2.1","nome":"Acessos"}]}]}
 ]'::jsonb), 5, 'importa 5 assuntos em árvore');
select is((select count(*)::int from public.assuntos_folha(:prova)), 3, 'folhas: 1, 3.1 e 3.2.1');
select is((select p.codigo from public.assuntos a join public.assuntos p on p.id = a.pai_id where a.codigo = '3.2.1'), '3.2', 'pai ligado pelo código');
select is(public.importar_edital(:prova, '[{"codigo":"1","nome":"Fundamentos (renomeado)"},{"codigo":"3","nome":"Medicamentos","filhos":[{"codigo":"3.1","nome":"Cálculo"},{"codigo":"3.2","nome":"Infusão","filhos":[{"codigo":"3.2.1","nome":"Acessos"}]}]}]'::jsonb),
          5, 'reimportar é idempotente');
select is((select count(*)::int from public.assuntos where prova_id = :prova), 5, 'sem duplicar assuntos');
select is((select nome from public.assuntos where codigo = '1' and prova_id = :prova), 'Fundamentos (renomeado)', 'reimportar atualiza o nome');
select throws_ok($$ select public.importar_edital('00000000-0000-4000-8000-0000000000aa', '[{"codigo":"7","nome":"A","filhos":[{"codigo":"8.1","nome":"B"}]}]') $$,
  '22023', null, 'subassunto precisa começar com o código do pai');
select throws_ok($$ select public.importar_edital('00000000-0000-4000-8000-0000000000aa', '[{"codigo":"7","nome":"A"},{"codigo":"7","nome":"B"}]') $$,
  '22023', null, 'código repetido é rejeitado');
select throws_ok($$ select public.importar_edital('00000000-0000-4000-8000-0000000000aa', '[]') $$, '22023', null, 'lista vazia é rejeitada');
select is((select count(*)::int from public.assuntos where prova_id = :prova), 5, 'importação inválida não deixa lixo (transação)');
select is((select proximo_passo from public.estado_onboarding()), 'enviar_materiais', 'depois do edital: enviar materiais');

select lives_ok($$ insert into public.materiais (id, prova_id, tipo, titulo, criado_por)
                   values ('aaaaaaaa-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000aa', 'livro', 'Livro', '11111111-1111-4111-8111-111111111111') $$,
  'admin envia um material');
select is((select proximo_passo from public.estado_onboarding()), 'aguardar_ingestao', 'material enviado: aguardar a ingestão');
reset role;
update public.materiais set status = 'erro', erro = 'x' where id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select proximo_passo from public.estado_onboarding()), 'corrigir_materiais', 'todos com erro: corrigir');
reset role;

-- guarda do cron: sem trechos com embedding (ou abaixo do mínimo) não abre lote
update public.materiais set status = 'pronto', erro = null, total_paginas = 1 where id = 'aaaaaaaa-0000-4000-8000-0000000000a1';
select pg_temp.como_servico();
update public.provas set geracao_ativa = true where id = :prova;
select is(public.abrir_lote_se_necessario(:prova), null, 'prova pronta sem trechos: cron não abre lote');
reset role;
insert into public.trechos (prova_id, material_id, ordem, pagina_inicio, pagina_fim, texto, embedding, modelo_embedding)
  values (:prova, 'aaaaaaaa-0000-4000-8000-0000000000a1', 0, 1, 1, 'Texto do trecho um.', pg_temp.vetor(1), 'teste'),
         (:prova, 'aaaaaaaa-0000-4000-8000-0000000000a1', 1, 1, 1, 'Texto do trecho dois.', pg_temp.vetor(2), 'teste');
select pg_temp.como_servico();
select is(public.abrir_lote_se_necessario(:prova), null, 'trechos abaixo do mínimo (50 por padrão): cron não abre lote');
reset role;
update public.configuracoes set valor = '2' where chave = 'trechos_minimos_para_gerar';
select pg_temp.como_servico();
select isnt(public.abrir_lote_se_necessario(:prova), null, 'com o mínimo de trechos, o lote abre');
reset role;
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select proximo_passo from public.estado_onboarding()), 'aguardar_precarga', 'material pronto e estoque abaixo do mínimo: pré-carga em andamento');
reset role;

-- permissões
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select throws_ok($$ select public.importar_edital('00000000-0000-4000-8000-0000000000aa', '[{"codigo":"9","nome":"x"}]') $$, '42501', null, 'estudante não importa edital');
select throws_ok($$ select public.ativar_prova('00000000-0000-4000-8000-0000000000aa') $$, '42501', null, 'estudante não ativa prova');
select is((select proximo_passo from public.estado_onboarding()), 'aguardar_precarga', 'estudante também vê o estado (para o estado vazio da tela)');
reset role;
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select lives_ok($$ select public.ativar_prova('00000000-0000-4000-8000-0000000000aa') $$, 'admin ativa a prova');
reset role;
select is((select count(*)::int from public.perfis where prova_atual_id = '00000000-0000-4000-8000-0000000000aa'), 2, 'prova atual definida para os dois usuários');
select * from finish();
rollback;
