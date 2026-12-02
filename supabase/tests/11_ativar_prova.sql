begin;
\ir fixtures_base.psql
select plan(8);

insert into public.provas (id, nome, ativa)
values ('00000000-0000-4000-8000-0000000000ab', 'Prova fictícia de ativação', false);

select pg_temp.como('22222222-2222-4222-8222-222222222222');
select is(public.prova_atual(), null::uuid, 'prova inativa não é a prova atual da estudante');
select throws_ok($$select public.ativar_prova('00000000-0000-4000-8000-0000000000ab')$$,
                 '42501', null, 'estudante não ativa prova');
reset role;
select pg_temp.como('33333333-3333-4333-8333-333333333333');
select throws_ok($$select public.ativar_prova('00000000-0000-4000-8000-0000000000ab')$$,
                 '42501', null, 'conta sem perfil não ativa prova');
reset role;
select pg_temp.como(null);
select throws_ok($$select public.ativar_prova('00000000-0000-4000-8000-0000000000ab')$$,
                 '42501', null, 'anônimo não ativa prova');
reset role;

select pg_temp.como('11111111-1111-4111-8111-111111111111');
select lives_ok($$select public.ativar_prova('00000000-0000-4000-8000-0000000000ab')$$, 'admin ativa a prova');
reset role;
select is((select count(*)::int from public.perfis where prova_atual_id = '00000000-0000-4000-8000-0000000000ab'),
          2, 'a prova foi definida para todos os perfis');
create temp table versoes_perfis on commit drop as
  select id, ctid::text as versao from public.perfis;

select pg_temp.como('11111111-1111-4111-8111-111111111111');
select lives_ok($$select public.ativar_prova('00000000-0000-4000-8000-0000000000ab')$$, 'admin pode repetir a ativação');
reset role;
select is((select count(*)::int from public.perfis p join pg_temp.versoes_perfis v using (id) where p.ctid::text <> v.versao),
          0, 'repetir a ativação não reescreve perfis que já apontam para a prova');

select * from finish();
rollback;
