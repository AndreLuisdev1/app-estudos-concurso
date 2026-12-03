-- O PostgREST exige WHERE nas atualizações. Perfis que já usam a prova ficam intactos.
create or replace function public.ativar_prova(p_prova uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.eh_admin() then raise exception 'apenas admin' using errcode = '42501'; end if;

  update public.provas set ativa = true where id = p_prova;
  if not found then raise exception 'prova inexistente' using errcode = 'P0002'; end if;

  update public.perfis
    set prova_atual_id = p_prova
    where prova_atual_id is distinct from p_prova;
end $$;
