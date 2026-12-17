-- Rode no Supabase: SQL Editor > New query

create table if not exists public.projects (
  id         bigint generated always as identity primary key,
  title      text not null,
  category   text not null check (category in ('Filme autoral','Branded content','Documentário')),
  year       text not null,
  duration   text,
  image_url  text not null,
  video_url  text,                 -- link do YouTube ou Vimeo
  position   int  not null default 0,
  published  boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.contacts (
  id         bigint generated always as identity primary key,
  name       text not null check (char_length(name) between 2 and 120),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  message    text not null check (char_length(message) between 10 and 4000),
  created_at timestamptz not null default now()
);

alter table public.projects enable row level security;
alter table public.contacts enable row level security;

-- Visitantes só LEEM projetos publicados
create policy "projects_public_read" on public.projects
  for select to anon using (published = true);

-- Visitantes só ENVIAM mensagens (não conseguem ler)
create policy "contacts_public_insert" on public.contacts
  for insert to anon with check (true);

-- Dados iniciais
insert into public.projects (title, category, year, duration, image_url, position) values
('Entrelinhas','Filme autoral','2024','04:18','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/LmQEjtQFc7i3XgAg5F7MxG.jpg',1),
('Cidade em Trânsito','Branded content','2024','01:42','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/WKdBeCSTdzst8sKpEdyKpe.jpg',2),
('O Som do Gesto','Documentário','2023','12:06','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/ioJs3r4qLGJXSYX8jpuCfD.jpg',3),
('Depois da Luz','Filme autoral','2023','02:51','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/kT5fL84DXQw8KLFscQEqiV.jpg',4);

-- ===== Fotos (rode também) =====
create table if not exists public.photos (
  id         bigint generated always as identity primary key,
  title      text not null,
  category   text not null check (category in ('Retrato','Eventos','Urbano')),
  image_url  text not null,
  position   int  not null default 0,
  published  boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.photos enable row level security;
create policy "photos_public_read" on public.photos
  for select to anon using (published = true);

insert into public.photos (title, category, image_url, position) values
('Retrato de estúdio','Retrato','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/ioJs3r4qLGJXSYX8jpuCfD.jpg',1),
('Luz da tarde','Urbano','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/WKdBeCSTdzst8sKpEdyKpe.jpg',2),
('Bastidores','Eventos','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/kT5fL84DXQw8KLFscQEqiV.jpg',3),
('Primeiro plano','Retrato','https://files.manuscdn.com/search-media/310519663914098265/jVSzyuFaZohvqrRDZqjfi7/LmQEjtQFc7i3XgAg5F7MxG.jpg',4);

-- =====================================================================
-- ADMIN (login para controlar vídeos, fotos e mensagens)
-- =====================================================================

create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;   -- sem policies: ninguém lê pela API

-- >>> TROQUE pelo e-mail que você vai usar para entrar no /admin <<<
insert into public.admins (email) values ('SEU_EMAIL_AQUI') on conflict do nothing;

create or replace function public.is_admin() returns boolean
language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.admins where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

-- Admin vê e altera tudo (inclusive rascunhos)
create policy "projects_admin_all" on public.projects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "photos_admin_all" on public.photos for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy "contacts_admin_read" on public.contacts for select to authenticated using (public.is_admin());
create policy "contacts_admin_delete" on public.contacts for delete to authenticated using (public.is_admin());

-- Armazenamento das imagens enviadas pelo painel
insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict do nothing;
create policy "media_public_read" on storage.objects for select using (bucket_id = 'media');
create policy "media_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
create policy "media_admin_update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
create policy "media_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());
