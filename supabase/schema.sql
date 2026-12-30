-- Vídeos de Análise do VAR (CBF) e controle de acesso por e-mail Google.
-- Já aplicado no projeto Supabase; fica aqui como referência.

create table public.var_videos (
  id bigint generated always as identity primary key,
  data date not null,
  jogo text not null,
  situacao text,
  decisao text,
  avaliacao text,
  slug text not null,
  vimeo_id text,
  n text,
  cats text[] not null            -- gol, pen, ver, id
);
create index var_videos_cats_idx on public.var_videos using gin (cats);
create index var_videos_data_idx on public.var_videos (data desc);

create table public.var_acesso (
  email text primary key check (email = lower(email)),
  nome text,
  status text not null default 'pendente' check (status in ('pendente','liberado','bloqueado')),
  pedido_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- e-mail do usuário logado, só quando entrou com Google
create or replace function public.var_email() returns text
language sql stable set search_path = '' as $$
  select case when coalesce(auth.jwt()->'app_metadata'->'providers', '[]'::jsonb) ? 'google'
              then lower(coalesce(auth.jwt()->>'email','')) else '' end
$$;

create or replace function public.var_is_admin() returns boolean
language sql stable set search_path = '' as $$
  select public.var_email() = 'EMAIL_DO_ADMINISTRADOR'  -- troque pelo Gmail do administrador
$$;

create or replace function public.var_tem_acesso() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.var_is_admin() or exists (
    select 1 from public.var_acesso a
    where a.email = public.var_email() and a.email <> '' and a.status = 'liberado')
$$;

alter table public.var_videos enable row level security;
alter table public.var_acesso enable row level security;

create policy "var_videos: só quem tem acesso lê" on public.var_videos
  for select to authenticated using (public.var_tem_acesso());

create policy "var_acesso: ver o próprio pedido ou admin" on public.var_acesso
  for select to authenticated using (email = public.var_email() or public.var_is_admin());

create policy "var_acesso: pedir acesso para si" on public.var_acesso
  for insert to authenticated
  with check ((email = public.var_email() and email <> '' and status = 'pendente') or public.var_is_admin());

create policy "var_acesso: admin altera" on public.var_acesso
  for update to authenticated using (public.var_is_admin()) with check (public.var_is_admin());

create policy "var_acesso: admin remove" on public.var_acesso
  for delete to authenticated using (public.var_is_admin());

revoke all on public.var_videos from anon;
revoke all on public.var_acesso from anon;
revoke insert, update, delete on public.var_videos from authenticated;

-- Este projeto não dá acesso automático às tabelas novas: permissões explícitas
grant select on public.var_videos to authenticated;
grant select, insert, update, delete on public.var_acesso to authenticated;
grant execute on function public.var_email(), public.var_is_admin(), public.var_tem_acesso() to authenticated;
revoke execute on function public.var_tem_acesso() from anon, public;
