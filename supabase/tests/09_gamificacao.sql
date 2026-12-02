-- Gamificação (P2): meta diária, teto de novas, XP, sequência com proteção, conquistas, treino.
begin;
\ir fixtures.psql
select plan(71);

update public.provas set meta_questoes_dia = 3, limite_novas_dia = 5 where id = '00000000-0000-4000-8000-000000000001';
-- 14 questões aprovadas (gabarito A); 15ª oficial; 16ª para contestar
insert into public.questoes (id, prova_id, assunto_id, origem, enunciado, alternativas, gabarito, justificativa, status, hash_conteudo)
select ('bbbbbbbb-0000-4000-8000-0000000002' || lpad(g::text, 2, '0'))::uuid, '00000000-0000-4000-8000-000000000001', pg_temp.assunto('4'),
       case when g = 15 then 'oficial'::public.origem_questao else 'gerada' end, 'Enunciado número ' || g,
       '[{"letra":"A","texto":"a"},{"letra":"B","texto":"b"},{"letra":"C","texto":"c"},{"letra":"D","texto":"d"},{"letra":"E","texto":"e"}]'::jsonb,
       'A', case when g = 15 then '' else 'j' end, 'aprovada', 'x'
  from generate_series(1, 16) g;
create function pg_temp.qid(n int) returns uuid language sql as $$ select ('bbbbbbbb-0000-4000-8000-0000000002' || lpad(n::text, 2, '0'))::uuid $$;
grant execute on function pg_temp.qid(int) to public;

-- ============ níveis (função pura)
select is(public.nivel_do_xp(0, 100), 1, 'nível 1 com 0 XP');
select is(public.nivel_do_xp(99, 100), 1, 'nível 1 com 99 XP');
select is(public.nivel_do_xp(100, 100), 2, 'nível 2 com 100 XP');
select is(public.nivel_do_xp(299, 100), 2, 'nível 2 com 299 XP');
select is(public.nivel_do_xp(300, 100), 3, 'nível 3 com 300 XP');
select is(public.nivel_do_xp(1000, 100), 5, 'nível 5 com 1000 XP (triangular: 1000 = 100·5·4/2)');

-- ============ estudante: um dia completo
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select meta from public.estado_do_dia()), 3, 'meta da prova (3)');
select is((select restantes_novas from public.estado_do_dia()), 5, 'teto de 5 novas por dia');
select is((select sequencia_status from public.estado_do_dia()), 'sem_sequencia', 'ainda sem sequência');
select is((select lembrete from public.estado_do_dia()), 'comece_hoje', 'lembrete: comece hoje');

create temp table r1 as select * from public.registrar_resposta(pg_temp.qid(1), 'A', 'cccccccc-0000-4000-8000-0000000000a1');
select is((select xp_ganho from r1), 10, 'acerto novo = 10 XP');
select is((select modo::text from r1), 'nova', 'modo nova');
select ok((select 'primeira_resposta' = any(conquistas) from r1), 'conquista: primeira resposta');
select is((select meta_cumprida_hoje from r1), false, 'meta ainda não cumprida (1/3)');
create temp table r2 as select * from public.registrar_resposta(pg_temp.qid(2), 'B', 'cccccccc-0000-4000-8000-0000000000a2');
select is((select xp_ganho from r2), 0, 'erro = 0 XP');
create temp table r3 as select * from public.registrar_resposta(pg_temp.qid(3), 'A', 'cccccccc-0000-4000-8000-0000000000a3');
select is((select xp_ganho from r3), 30, '3ª resposta cumpre a meta: 10 (acerto) + 20 (bônus da meta)');
select is((select sequencia from r3), 1, 'sequência = 1');
select ok((select 'meta_1' = any(conquistas) from r3), 'conquista: meta cumprida');
select is((select xp_total from r3), 40, 'XP total 40');
select is((select nivel from r3), 1, 'ainda nível 1');
select is((select sequencia_status from public.estado_do_dia()), 'garantida_hoje', 'sequência garantida hoje');
select is((select lembrete from public.estado_do_dia()), 'meta_cumprida', 'lembrete: meta cumprida');
select is((select treino_pendentes from public.estado_do_dia()), 1, 'uma errada aguardando treino');
select is((select novas_hoje from public.estado_do_dia()), 3, '3 novas hoje');

-- treino: refazer a errada, 5 XP, não conta no teto, sem novo bônus de meta
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'treino')), 1, 'treino traz a errada');
create temp table r4 as select * from public.registrar_resposta(pg_temp.qid(2), 'A', 'cccccccc-0000-4000-8000-0000000000a4');
select is((select modo::text from r4), 'refazer', 'servidor marca refazer (já respondida antes), mesmo o cliente dizendo "nova"');
select is((select xp_ganho from r4), 5, 'acerto no treino = 5 XP');
select is((select sequencia from r4), 1, 'sequência não muda no mesmo dia');
select is((select treino_pendentes from public.estado_do_dia()), 0, 'treino zerado');
select is((select novas_hoje from public.estado_do_dia()), 3, 'treino não conta no teto de novas');

-- reenvio com o mesmo id_cliente: idempotente, sem XP duplicado
select is((select xp_ganho from public.registrar_resposta(pg_temp.qid(1), 'A', 'cccccccc-0000-4000-8000-0000000000a1')), 10, 'reenvio devolve o XP original');
select is((select xp_total from public.progresso_efetivo()), 45, 'XP total não duplica (40 + 5)');

-- teto de novas: 5 por dia
select lives_ok($$ select public.registrar_resposta(pg_temp.qid(4), 'A', gen_random_uuid()) $$, '4ª nova');
select lives_ok($$ select public.registrar_resposta(pg_temp.qid(5), 'B', gen_random_uuid()) $$, '5ª nova');
select throws_ok($$ select public.registrar_resposta(pg_temp.qid(6), 'A', gen_random_uuid()) $$, 'DL001', 'limite_diario_atingido',
  '6ª nova no dia é recusada (teto configurável)');
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'novas')), 0, 'sem novas depois do teto');
select is((select count(*)::int from public.proximas_questoes('00000000-0000-4000-8000-000000000001', 10, 'treino')), 1, 'treino continua liberado (a errada Q5)');
select is((select lembrete from public.estado_do_dia()), 'meta_cumprida', 'meta já cumprida segue prevalecendo');
select lives_ok($$ select public.registrar_resposta(pg_temp.qid(5), 'A', gen_random_uuid()) $$, 'treino não esbarra no teto');

-- meta pessoal
select throws_ok($$ select public.definir_meta_diaria(0) $$, '22023', null, 'meta 0 recusada');
select lives_ok($$ select public.definir_meta_diaria(7) $$, 'define meta 7');
select is((select meta from public.estado_do_dia()), 7, 'meta pessoal vale no lugar da da prova');

-- modo prova real: oficial pedida como prova_real vale como prova_real; gerada vira nova
reset role;
update public.provas set limite_novas_dia = 20 where id = '00000000-0000-4000-8000-000000000001';
select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is((select modo::text from public.registrar_resposta(pg_temp.qid(15), 'A', gen_random_uuid(), null, 'prova_real')), 'prova_real', 'oficial em modo prova real');
select is((select modo::text from public.registrar_resposta(pg_temp.qid(7), 'A', gen_random_uuid(), null, 'prova_real')), 'nova', 'gerada não vira prova real');

-- questão contestada: sem XP
select lives_ok($$ select public.contestar_questao(pg_temp.qid(16)) $$, 'contestar sai do estoque');
select is((select xp_ganho from public.registrar_resposta(pg_temp.qid(16), 'A', gen_random_uuid())), 0, 'resposta a questão contestada não rende XP');

-- ============ configuração inválida é recusada (quebraria toda resposta)
reset role;
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select throws_ok($$ update public.configuracoes set valor = '"Marte/Olympus"' where chave = 'fuso_estudo' $$, '22023', null, 'fuso inexistente é recusado');
select throws_ok($$ update public.configuracoes set valor = '{"protecao_a_cada_dias": 0}' where chave = 'gamificacao' $$, '22023', null, 'divisor zero é recusado');
select throws_ok($$ update public.configuracoes set valor = '{"xp_acerto": 99999}' where chave = 'gamificacao' $$, '22023', null, 'XP que estoura o campo é recusado');
select throws_ok($$ update public.configuracoes set valor = '{"xp_acerto": -1}' where chave = 'gamificacao' $$, '22023', null, 'XP negativo é recusado');
select throws_ok($$ update public.configuracoes set valor = '0' where chave = 'trechos_minimos_para_gerar' $$, '22023', null, 'mínimo de trechos precisa ser >= 1');
select lives_ok($$ update public.configuracoes set valor = '{"xp_acerto": 12}' where chave = 'gamificacao' $$, 'admin ajusta o XP (os demais usam o padrão)');
reset role;
update public.configuracoes set valor = '{"xp_acerto": 10, "xp_treino": 5, "xp_meta": 20, "xp_base_nivel": 100, "protecao_a_cada_dias": 7, "protecoes_max": 2, "meta_padrao": 20, "limite_novas_padrao": 20}' where chave = 'gamificacao';
select pg_temp.como('22222222-2222-4222-8222-222222222222');

-- ============ RLS e privilégios
select is((select count(*)::int from public.progresso_usuario), 1, 'estudante lê só o próprio progresso');
select throws_ok($$ update public.progresso_usuario set xp_total = 999999 $$, '42501', null, 'estudante não altera o próprio XP direto');
select throws_ok($$ insert into public.conquistas_usuario (usuario_id, codigo) values ('22222222-2222-4222-8222-222222222222', 'nivel_5') $$, '42501', null, 'conquista não se concede direto');
select ok(not has_function_privilege('authenticated', 'public.avaliar_conquistas(uuid)', 'execute'), 'avaliar_conquistas é interno');
reset role;

-- ============ admin: sequência por dia, proteção e perda
update public.progresso_usuario set meta_diaria = 1 where usuario_id = '11111111-1111-4111-8111-111111111111';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
-- respostas com data de anteontem, ontem e hoje (a sequência é por data da resposta)
create temp table s1 as select * from public.registrar_resposta(pg_temp.qid(8),  'A', gen_random_uuid(), null, 'nova', now() - interval '2 days');
select is((select sequencia_atual from public.progresso_usuario), 1, 'dia 1 da sequência (resposta de anteontem)');
create temp table s2 as select * from public.registrar_resposta(pg_temp.qid(9),  'A', gen_random_uuid(), null, 'nova', now() - interval '1 day');
select is((select sequencia_atual from public.progresso_usuario), 2, 'dia 2 (resposta de ontem)');
create temp table s3 as select * from public.registrar_resposta(pg_temp.qid(10), 'A', gen_random_uuid());
select is((select sequencia from s3), 3, 'dia 3 (hoje)');
select ok((select 'sequencia_3' = any(conquistas) from s3), 'conquista: sequência de 3 dias');
reset role;

-- proteção cobre 2 dias perdidos: último = hoje-3, sequência 6, 2 proteções; ao cumprir hoje vira 7 e ganha 1 proteção
delete from public.respostas where usuario_id = '11111111-1111-4111-8111-111111111111';
update public.progresso_usuario set sequencia_atual = 6, maior_sequencia = 6, protecoes = 2, ultimo_dia_meta = public.dia_local(now()) - 3
 where usuario_id = '11111111-1111-4111-8111-111111111111';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select sequencia_status from public.estado_do_dia()), 'protegida', 'dois dias perdidos, duas proteções: sequência protegida');
select is((select sequencia from public.estado_do_dia()), 6, 'sequência preservada na tela');
select is((select lembrete from public.estado_do_dia()), 'meta_pendente', 'lembrete dentro do app: falta cumprir a meta');
create temp table p1 as select * from public.registrar_resposta(pg_temp.qid(11), 'A', gen_random_uuid());
select is((select sequencia from p1), 7, 'sequência continua (7)');
select is((select protecoes from p1), 1, 'gastou 2 proteções e ganhou 1 ao completar 7 dias');
select ok((select 'sequencia_7' = any(conquistas) from p1), 'conquista: semana completa');
reset role;

-- perda: último = hoje-3 com apenas 1 proteção => zera e recomeça em 1 (proteção não é gasta)
delete from public.respostas where usuario_id = '11111111-1111-4111-8111-111111111111';
update public.progresso_usuario set sequencia_atual = 6, protecoes = 1, ultimo_dia_meta = public.dia_local(now()) - 3
 where usuario_id = '11111111-1111-4111-8111-111111111111';
select pg_temp.como('11111111-1111-4111-8111-111111111111');
select is((select sequencia_status from public.estado_do_dia()), 'perdida', 'faltou além das proteções: sequência perdida');
select is((select sequencia from public.estado_do_dia()), 0, 'tela mostra 0');
create temp table p2 as select * from public.registrar_resposta(pg_temp.qid(12), 'A', gen_random_uuid());
select is((select sequencia from p2), 1, 'recomeça em 1');
select is((select protecoes from p2), 1, 'proteção restante intacta');
select is((select maior_sequencia from public.estado_do_dia()), 7, 'maior sequência histórica preservada');
reset role;

select * from finish();
rollback;
