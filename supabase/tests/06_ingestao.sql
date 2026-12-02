begin;
\ir fixtures.psql
select plan(14);

select pg_temp.como('22222222-2222-4222-8222-222222222222');
insert into public.materiais (id, prova_id, tipo, titulo, criado_por, storage_path)
values ('aaaaaaaa-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'prova_anterior', 'Prova 2025',
        '22222222-2222-4222-8222-222222222222', '00000000-0000-4000-8000-000000000001/aaaaaaaa-0000-4000-8000-000000000002.pdf');
select is(public.salvar_paginas('aaaaaaaa-0000-4000-8000-000000000002',
  '[{"pagina":1,"texto":"Questão 1. Sobre a sepse, assinale a alternativa correta."},{"pagina":2,"texto":"","precisa_ocr":true}]', 2), 2,
  'salva 2 páginas extraídas no navegador');
select is(public.finalizar_extracao('aaaaaaaa-0000-4000-8000-000000000002')::text, 'ocr_pendente', 'página sem texto => OCR pendente');
reset role;

select pg_temp.como_servico();
select is((select id from public.reivindicar_material('ocr_pendente')), 'aaaaaaaa-0000-4000-8000-000000000002'::uuid, 'worker pega material para OCR');
select public.salvar_texto_ocr('aaaaaaaa-0000-4000-8000-000000000002', 2, 'Questão 2. O lactato sérico elevado na sepse indica hipoperfusão tecidual.');
select is((select status::text from public.materiais where id = 'aaaaaaaa-0000-4000-8000-000000000002'), 'fatiamento_pendente', 'OCR concluído => fatiamento');
select is(public.salvar_trechos('aaaaaaaa-0000-4000-8000-000000000002',
  '[{"ordem":0,"pagina_inicio":1,"pagina_fim":2,"texto":"Questão 1. Sobre a sepse, assinale a alternativa correta. Questão 2. O lactato sérico elevado na sepse indica hipoperfusão tecidual.","tokens_aprox":40}]'), 1,
  'grava trechos');
select is((select status::text from public.materiais where id = 'aaaaaaaa-0000-4000-8000-000000000002'), 'embeddings_pendentes', 'aguarda embeddings');
select is(public.salvar_embeddings('aaaaaaaa-0000-4000-8000-000000000002', 'cloudflare:@cf/baai/bge-m3',
  jsonb_build_array(jsonb_build_object('id', (select id from public.trechos where material_id = 'aaaaaaaa-0000-4000-8000-000000000002'),
                                       'embedding', pg_temp.vetor(3)::text))), 1, 'grava embedding');
select is((select status::text from public.materiais where id = 'aaaaaaaa-0000-4000-8000-000000000002'), 'pronto', 'material pronto');

-- busca híbrida
select is((select material_titulo from public.buscar_trechos('00000000-0000-4000-8000-000000000001', pg_temp.vetor(3), 'lactato sepse', 3) limit 1),
  'Prova 2025', 'busca híbrida: vetor + texto acham o trecho certo');
select is((select material_titulo from public.buscar_trechos('00000000-0000-4000-8000-000000000001', pg_temp.vetor(2, 0.1), 'zzzz', 3) limit 1),
  'Livro de Exemplo', 'busca só vetorial quando o texto não casa');
select is((select count(*)::int from public.buscar_trechos('00000000-0000-4000-8000-000000000001', pg_temp.vetor(1), 'sepse', 5, array['livro']::public.tipo_material[])), 2,
  'filtro por tipo de material');
select ok(public.verificar_citacao('aaaaaaaa-0000-4000-8000-000000000002', 1, 'O lactato sérico elevado na sepse indica'), 'citação vale na página vizinha');
reset role;

-- reprocessar e excluir
insert into public.questoes (id, prova_id, assunto_id, origem, enunciado, alternativas, gabarito, justificativa, status, hash_conteudo) values
 ('bbbbbbbb-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001', pg_temp.assunto('12'), 'gerada', 'Sobre lactato',
  '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]', 'B', 'j', 'aprovada', 'x');
insert into public.questao_citacoes (questao_id, material_id, pagina, citacao, papel, verificada)
values ('bbbbbbbb-0000-4000-8000-000000000009', 'aaaaaaaa-0000-4000-8000-000000000002', 2, 'O lactato sérico elevado na sepse indica', 'gerador', true);
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select public.reprocessar_material('aaaaaaaa-0000-4000-8000-000000000002', 'fatiamento');
select is((select status::text from public.questoes where id = 'bbbbbbbb-0000-4000-8000-000000000009'), 'aprovada', 'reprocessar mantém questões (citação literal continua válida)');
delete from public.materiais where id = 'aaaaaaaa-0000-4000-8000-000000000002';
select is((select status::text from public.questoes where id = 'bbbbbbbb-0000-4000-8000-000000000009'), 'retirada', 'excluir material retira questões que o citavam');
reset role;

select * from finish();
rollback;
