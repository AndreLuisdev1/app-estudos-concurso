begin;
\ir fixtures.psql
select plan(19);

update public.materiais set sha256 = repeat('a', 64);
insert into public.provas (id, nome) values ('00000000-0000-4000-8000-000000000002', 'Outra prova de teste');
insert into public.materiais (prova_id, tipo, titulo, status, total_paginas, sha256, criado_por)
values ('00000000-0000-4000-8000-000000000002', 'livro', 'Outro material fictício', 'pronto', 1,
        repeat('b', 64), '11111111-1111-4111-8111-111111111111');
insert into public.paginas_material (material_id, pagina, texto, origem)
select id, 1, 'medida isolada mais eficaz para prevenir infecções', 'pdf_texto'
from public.materiais where sha256 = repeat('b', 64);
create function pg_temp.lote(p_citacao text, p_gabarito text default 'A', p_hash text default repeat('a', 64))
returns jsonb language sql as $$
  select jsonb_build_object('versao', 1, 'lote', '00000000-0000-4000-8000-000000000050',
    'questoes', jsonb_build_array(jsonb_build_object('assunto', '1', 'enunciado', 'Qual é a medida indicada no texto?',
      'alternativas', '[{"letra":"A","texto":"Higienização"},{"letra":"B","texto":"Opção B"},{"letra":"C","texto":"Opção C"},{"letra":"D","texto":"Opção D"},{"letra":"E","texto":"Opção E"}]'::jsonb,
      'gabarito', p_gabarito, 'justificativa', 'O trecho do material identifica a medida indicada.',
      'citacoes', jsonb_build_array(jsonb_build_object('material_sha256', p_hash, 'pagina', 1, 'citacao', p_citacao)))))
$$;
create function pg_temp.importar(p_lote jsonb) returns jsonb language sql as $$
  select public.importar_lote_questoes('00000000-0000-4000-8000-000000000001', p_lote)
$$;
grant execute on function pg_temp.lote(text,text,text), pg_temp.importar(jsonb) to authenticated, anon;

update public.provedores_modelo set ativo = false;
select is((select count(*) from public.provedores_modelo where ativo), 0::bigint, 'todos os provedores desligados durante a importação');
select is(public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001'), null, 'reposição começa desligada');
select pg_temp.como(null);
select throws_ok($$select pg_temp.importar('{}')$$, '42501', null, 'anônimo não importa');
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select throws_ok($$select pg_temp.importar('{}')$$, '42501', null, 'estudante não importa');
select throws_ok($$select public.revisar_questao_gerada(null, 'aprovada')$$, '42501', null, 'estudante não aprova');
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is(pg_temp.importar(pg_temp.lote('citação inventada para este teste')) #>> '{0,status}', 'invalida', 'rejeita citação inventada');
select is(pg_temp.importar(pg_temp.lote(repeat(' ', 24))) #>> '{0,status}', 'invalida', 'rejeita citação feita só de espaços');
select is(pg_temp.importar(pg_temp.lote('medida isolada mais eficaz para prevenir infecções', 'F')) #>> '{0,status}', 'invalida', 'rejeita gabarito inválido');
select is(pg_temp.importar(pg_temp.lote('medida isolada mais eficaz para prevenir infecções', 'A', repeat('b', 64))) #>> '{0,status}', 'invalida', 'rejeita fonte fora da prova');
select is(pg_temp.importar(pg_temp.lote('medida isolada mais eficaz para prevenir infecções')) #>> '{0,status}', 'importada', 'importa para revisão');
select is(pg_temp.importar(pg_temp.lote('medida isolada mais eficaz para prevenir infecções')) #>> '{0,status}', 'existente', 'mesmo lote é idempotente');
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*) from public.questoes), 0::bigint, 'estudante não vê pendência');
select is((select count(*) from public.questao_citacoes), 0::bigint, 'estudante não vê as citações da pendência');
reset role;
update public.paginas_material set texto = 'Arquivo republicado com outro texto.' where pagina = 1
and material_id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select throws_ok($$select public.revisar_questao_gerada((select id from public.questoes), 'aprovada')$$,
  '22023', null, 'aprovação verifica o texto atual da fonte');
reset role;
update public.paginas_material set texto = 'medida isolada mais eficaz para prevenir infecções' where pagina = 1
and material_id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select lives_ok($$select public.revisar_questao_gerada((select id from public.questoes), 'aprovada')$$, 'admin aprova com citações válidas');
select is(pg_temp.importar(pg_temp.lote('medida isolada mais eficaz para prevenir infecções')) #>> '{0,status}', 'existente',
  'reimportação preserva a aprovação');
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select count(*) from public.questoes where status = 'aprovada'), 1::bigint, 'aprovada fica visível');
reset role;
select pg_temp.como_servico();
update public.provas set geracao_ativa = true where id = '00000000-0000-4000-8000-000000000001';
select public.abrir_lote_se_necessario('00000000-0000-4000-8000-000000000001');
create temp table reposicao as select * from public.reivindicar_tarefa();
select is(
  public.contexto_reposicao((select id from reposicao)) #>> '{exemplos_base,0,enunciado}',
  'Qual é a medida indicada no texto?', 'reposição recebe exemplo aprovado da base');
select ok(jsonb_array_length(public.contexto_reposicao((select id from reposicao)) -> 'trechos') > 0,
  'reposição recebe trechos dos materiais prontos da prova');
select * from finish();
rollback;
