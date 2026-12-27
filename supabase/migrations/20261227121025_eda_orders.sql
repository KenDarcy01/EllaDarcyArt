-- Ella Darcy Art: pet portrait orders.
--
-- This Supabase project is shared with other apps, so everything here is
-- prefixed "eda_" and nothing belonging to them is touched. Having an account
-- in the project gives no access to orders: only users listed in eda_admins can
-- see them. Admins are matched by user ID, not email, because an email address
-- can be typed by anyone who signs up to one of the other apps.

create table public.eda_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.eda_admins enable row level security;
revoke all on public.eda_admins from anon, authenticated;

create table public.eda_orders (
  id text primary key check (id ~ '^ED-[A-Z2-9]{8}$'),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 100),
  email text not null check (char_length(email) <= 200 and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  contact text not null default '' check (char_length(contact) <= 100),
  address text not null check (char_length(address) between 1 and 500),
  size text not null check (char_length(size) between 1 and 40),
  pets smallint not null check (pets between 1 and 10),
  pet_names text not null check (char_length(pet_names) between 1 and 200),
  price numeric(8, 2) check (price >= 0),
  needed_by date,
  notes text not null default '' check (char_length(notes) <= 2000),
  may_share boolean not null default false,
  photo_count smallint not null check (photo_count between 1 and 5),
  status text not null default 'new'
    check (status in ('new', 'accepted', 'drawing', 'finished', 'posted', 'cancelled')),
  deposit_paid boolean not null default false,
  balance_paid boolean not null default false,
  artist_notes text not null default '' check (char_length(artist_notes) <= 5000)
);
create index eda_orders_created_at_idx on public.eda_orders (created_at desc);
alter table public.eda_orders enable row level security;

create function public.eda_is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.eda_admins where user_id = (select auth.uid())) $$;

-- Caps what a flood of junk orders could use up in the shared project.
create function public.eda_can_order() returns boolean
language sql stable security definer set search_path = ''
as $$ select count(*) < 50 from public.eda_orders where created_at > now() - interval '1 day' $$;

-- A photo is accepted only for an order placed in the last hour, and only in one
-- of the slots that order asked for: <order id>/<0 to photo_count - 1>.jpg
create function public.eda_can_upload(path text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.eda_orders o
    where o.created_at > now() - interval '1 hour'
      and path ~ '^ED-[A-Z2-9]{8}/[0-4][.]jpg$'
      and o.id = split_part(path, '/', 1)
      and substr(split_part(path, '/', 2), 1, 1)::int < o.photo_count
  )
$$;

revoke all on function public.eda_is_admin() from public, anon, authenticated;
revoke all on function public.eda_can_order() from public, anon, authenticated;
revoke all on function public.eda_can_upload(text) from public, anon, authenticated;
grant execute on function public.eda_is_admin() to authenticated;
grant execute on function public.eda_can_order() to anon, authenticated;
grant execute on function public.eda_can_upload(text) to anon, authenticated;

-- Customers can fill in their own columns and nothing else. Admins can read and
-- delete orders, and change only the tracking columns.
revoke all on public.eda_orders from anon, authenticated;
grant insert (id, name, email, contact, address, size, pets, pet_names, price, needed_by, notes, may_share, photo_count)
  on public.eda_orders to anon, authenticated;
grant select, delete on public.eda_orders to authenticated;
grant update (status, deposit_paid, balance_paid, artist_notes) on public.eda_orders to authenticated;

create policy "eda anyone can order" on public.eda_orders
  for insert to anon, authenticated with check ((select public.eda_can_order()));
create policy "eda admins read" on public.eda_orders
  for select to authenticated using ((select public.eda_is_admin()));
create policy "eda admins track" on public.eda_orders
  for update to authenticated using ((select public.eda_is_admin())) with check ((select public.eda_is_admin()));
create policy "eda admins delete" on public.eda_orders
  for delete to authenticated using ((select public.eda_is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('eda-order-photos', 'eda-order-photos', false, 1000000, array['image/jpeg']);

create policy "eda customers add photos" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'eda-order-photos' and public.eda_can_upload(name));
create policy "eda admins read photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'eda-order-photos' and (select public.eda_is_admin()));
create policy "eda admins delete photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'eda-order-photos' and (select public.eda_is_admin()));
