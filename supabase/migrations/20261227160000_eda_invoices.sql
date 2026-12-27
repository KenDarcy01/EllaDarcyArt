-- Ella's Art: branded invoices.
--
-- One invoice per order. It starts as a request for the deposit and ends as the
-- receipt. Each one is a copy of the details on the day it was made, and it stays
-- when its order is deleted, because tax records have to be kept.

-- Who the invoices are from. Kept here, not in the code, because the code is public.
create table public.eda_business (
  id boolean primary key default true check (id), -- only one row can exist
  legal_name text not null check (char_length(btrim(legal_name)) between 1 and 100),
  address text not null check (char_length(btrim(address)) between 1 and 300),
  payment_details text not null default '' check (char_length(payment_details) <= 300)
);

create table public.eda_invoices (
  number integer primary key check (number > 1000),
  order_id text not null unique,
  issued_on date not null,
  seller_name text not null,
  seller_address text not null,
  payment_details text not null,
  customer_name text not null,
  customer_email text not null,
  customer_address text not null,
  pet_names text not null,
  size text not null,
  pets smallint not null,
  price numeric(8, 2) not null check (price > 0),
  postage numeric(8, 2) not null check (postage >= 0),
  deposit numeric(8, 2) not null check (deposit >= 0),
  ready_on date,
  note text not null check (char_length(note) <= 300),
  pay_link text not null check (pay_link = '' or (pay_link ~ '^https://[^[:space:]]+$' and char_length(pay_link) <= 500)),
  deposit_paid_on date,
  balance_paid_on date,
  cancelled boolean not null default false,
  check (deposit < price + postage)
);

alter table public.eda_business enable row level security;
alter table public.eda_invoices enable row level security;
revoke all on public.eda_business, public.eda_invoices from anon, authenticated;
grant select, insert, update on public.eda_business to authenticated;
grant select on public.eda_invoices to authenticated;

create policy "eda admins read business" on public.eda_business
  for select to authenticated using ((select public.eda_is_admin()));
create policy "eda admins add business" on public.eda_business
  for insert to authenticated with check ((select public.eda_is_admin()));
create policy "eda admins change business" on public.eda_business
  for update to authenticated using ((select public.eda_is_admin())) with check ((select public.eda_is_admin()));
create policy "eda admins read invoices" on public.eda_invoices
  for select to authenticated using ((select public.eda_is_admin()));

-- Makes the invoice for an order, or changes it while money is still owed. This is
-- the only way to write one, so numbers run in order with no gaps.
create function public.eda_save_invoice(
  p_order_id text, p_price numeric, p_postage numeric, p_deposit numeric,
  p_ready_on date, p_note text, p_pay_link text
) returns public.eda_invoices
language plpgsql security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Dublin')::date;
  o public.eda_orders;
  b public.eda_business;
  i public.eda_invoices;
begin
  if not public.eda_is_admin() then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  lock table public.eda_invoices in share row exclusive mode;

  select * into o from public.eda_orders where id = p_order_id;
  if not found then raise exception 'no such order' using errcode = 'P0002'; end if;
  select * into b from public.eda_business;
  if not found then raise exception 'business details missing' using errcode = 'P0002', hint = 'business'; end if;

  select * into i from public.eda_invoices where order_id = p_order_id;
  if found then
    if i.balance_paid_on is not null then
      raise exception 'invoice is already paid' using errcode = '55000';
    end if;
    update public.eda_invoices set
      seller_name = b.legal_name, seller_address = b.address, payment_details = b.payment_details,
      price = p_price, postage = p_postage,
      -- What was asked for and paid can't change afterwards.
      deposit = case when i.deposit_paid_on is null then p_deposit else i.deposit end,
      ready_on = p_ready_on, note = p_note, pay_link = p_pay_link
    where order_id = p_order_id returning * into i;
  else
    insert into public.eda_invoices (
      number, order_id, issued_on, seller_name, seller_address, payment_details,
      customer_name, customer_email, customer_address, pet_names, size, pets,
      price, postage, deposit, ready_on, note, pay_link, deposit_paid_on, balance_paid_on, cancelled
    ) values (
      (select coalesce(max(number), 1000) + 1 from public.eda_invoices), o.id, today,
      b.legal_name, b.address, b.payment_details,
      o.name, o.email, o.address, o.pet_names, o.size, o.pets,
      p_price, p_postage, p_deposit, p_ready_on, p_note, p_pay_link,
      case when o.deposit_paid then today end, case when o.balance_paid then today end, o.status = 'cancelled'
    ) returning * into i;
  end if;
  return i;
end
$$;
revoke all on function public.eda_save_invoice(text, numeric, numeric, numeric, date, text, text) from public, anon, authenticated;
grant execute on function public.eda_save_invoice(text, numeric, numeric, numeric, date, text, text) to authenticated;

-- Ticking "Deposit paid" or "Balance paid" on an order dates its invoice. The
-- payment link is cleared, because it was for the amount that has just been paid.
create function public.eda_track_invoice() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  today date := (now() at time zone 'Europe/Dublin')::date;
begin
  update public.eda_invoices set
    deposit_paid_on = case when new.deposit_paid then coalesce(deposit_paid_on, today) end,
    balance_paid_on = case when new.balance_paid then coalesce(balance_paid_on, today) end,
    pay_link = case when (new.deposit_paid, new.balance_paid) is distinct from (old.deposit_paid, old.balance_paid)
      then '' else pay_link end,
    cancelled = new.status = 'cancelled'
  where order_id = new.id;
  return null;
end
$$;
revoke all on function public.eda_track_invoice() from public, anon, authenticated;
create trigger eda_track_invoice after update of deposit_paid, balance_paid, status on public.eda_orders
  for each row execute function public.eda_track_invoice();
