-- The first step of the order timeline is the artist's own check of the photo and
-- the details. This remembers that she has done it.
alter table public.eda_orders add column details_checked boolean not null default false;
grant update (details_checked) on public.eda_orders to authenticated;
