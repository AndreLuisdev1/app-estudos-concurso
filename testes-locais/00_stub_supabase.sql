-- Interfaces mínimas do Supabase para uma instância dedicada de PostgreSQL.
do $$
begin
  if not exists (select from pg_roles where rolname = 'postgres') then
    create role postgres nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

create schema extensions;
grant usage on schema extensions to public;
grant create on schema extensions, public to postgres;
create extension pgtap with schema extensions;

create schema auth;
grant usage on schema auth to postgres, anon, authenticated, service_role;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb
);
grant all on auth.users to postgres;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
$$;

create schema storage authorization postgres;
set role postgres;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  metadata jsonb
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select on storage.objects to authenticated;
reset role;

create schema cron authorization postgres;
set role postgres;
create table cron.job (jobid bigint generated always as identity primary key, jobname text, schedule text, command text);
create function cron.schedule(p_nome text, p_intervalo text, p_sql text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (p_nome, p_intervalo, p_sql) returning jobid
$$;
reset role;

create schema vault;
create table vault.decrypted_secrets (name text, decrypted_secret text);
grant usage on schema vault to postgres;
grant select on vault.decrypted_secrets to postgres;

create schema net;
grant usage on schema net to postgres;
create table net.chamadas (id bigint generated always as identity, destino text);
grant select, insert on net.chamadas to postgres;
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer)
returns bigint language sql as $$ insert into net.chamadas (destino) values (url) returning id $$;
