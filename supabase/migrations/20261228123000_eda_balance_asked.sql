-- The order timeline in the tracker needs to remember one more thing: that the
-- artist has sent the request for the balance and is waiting for the money.
alter table public.eda_orders add column balance_asked boolean not null default false;
grant update (balance_asked) on public.eda_orders to authenticated;
