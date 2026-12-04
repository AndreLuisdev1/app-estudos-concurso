begin;
\ir fixtures.psql
select plan(10);

insert into public.materiais (id, prova_id, tipo, titulo, banca, status, estilo_referencia)
values ('aaaaaaaa-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001',
        'prova_anterior', 'Caderno fictício de referência', 'Banca fictícia', 'pronto', true);

insert into public.questoes (prova_id, assunto_id, origem, enunciado, alternativas, gabarito,
                             justificativa, status, hash_conteudo, material_id)
select '00000000-0000-4000-8000-000000000001', pg_temp.assunto('1'), origem::public.origem_questao,
       enunciado, '[{"letra":"A","texto":"AA"},{"letra":"B","texto":"BB"},{"letra":"C","texto":"CC"},{"letra":"D","texto":"DD"},{"letra":"E","texto":"EE"}]',
       'A', 'Justificativa fictícia para as cinco opções.', status::public.status_questao, '', material::uuid
  from (values
      ('oficial', 'Paciente de 40 anos: assinale a INCORRETA.', 'aprovada', 'aaaaaaaa-0000-4000-8000-000000000004'),
      ('gerada', 'Identifique a opção indicada pelo texto.', 'aprovada', null),
      ('gerada', 'Qual opção usar, EXCETO a indicada?', 'em_revisao', null)
  ) dados(origem, enunciado, status, material);

insert into storage.objects (bucket_id, name, metadata) values ('materiais', 'admin-teste-espaco-ficticio.pdf', '{"size":123}');

select pg_temp.como('22222222-2222-4222-8222-222222222222');
select throws_ok($$select public.estilo_admin('00000000-0000-4000-8000-000000000001')$$, '42501', null, 'estudante não consulta comparação de estilo');
select throws_ok($$select public.espaco_admin()$$, '42501', null, 'estudante não consulta o espaço');
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select cmp_ok((select banco_bytes from public.espaco_admin()), '>', 0::bigint, 'mostra o tamanho do banco');
select cmp_ok((select arquivos_bytes from public.espaco_admin()), '>=', 123::bigint, 'contabiliza o arquivo no Storage');
select is((select media_enunciado from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'oficial'), length('Paciente de 40 anos: assinale a INCORRETA.')::numeric, 'mede caracteres Unicode');
select is((select media_alternativa from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'oficial'), 2::numeric, 'mede as alternativas');
select results_eq($$select negativas_pct, casos_pct from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'oficial'$$,
                  $$values (100::numeric, 100::numeric)$$, 'reconhece instrução negativa e caso clínico');
select results_eq($$select total, negativas_pct from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'gerada'$$,
                  $$values (1::bigint, 0::numeric)$$, 'ignora questão pendente na comparação');
select is((select bancas_referencia from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'oficial'), array['Banca fictícia'], 'lista as bancas dos exemplos em uso');
update public.materiais set estilo_referencia = false where id = 'aaaaaaaa-0000-4000-8000-000000000004';
select results_eq($$select total, exemplos from public.estilo_admin('00000000-0000-4000-8000-000000000001') where origem = 'oficial'$$,
                  $$values (1::bigint, 0::bigint)$$, 'desmarcar exclui exemplos e preserva estatística das oficiais');

select * from finish();
rollback;
