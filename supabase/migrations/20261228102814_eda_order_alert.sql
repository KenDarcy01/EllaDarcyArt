-- Two dates the site's own code keeps on each order. Customers and tracker
-- users can't set either: the column grants in the first migration don't list them.
--
-- alerted_at: when the new-order email for this order went out. Set by the
--   eda-order-alert function so that each order is announced once.
-- done_at: when the order was posted or cancelled. Customers' photos are due
--   to be deleted three months after this.

alter table public.eda_orders
  add column alerted_at timestamptz,
  add column done_at timestamptz;

update public.eda_orders set done_at = now() where status in ('posted', 'cancelled');

create function public.eda_track_done() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status in ('posted', 'cancelled') then
    if old.status not in ('posted', 'cancelled') then new.done_at := now(); end if;
  else
    new.done_at := null;
  end if;
  return new;
end $$;
revoke all on function public.eda_track_done() from public, anon, authenticated;

create trigger eda_track_done before update of status on public.eda_orders
  for each row execute function public.eda_track_done();
