-- When the automatic "we've got your request" email went to the customer.
-- Set only by the eda-order-alert function, so that each order gets one.
-- Customers and tracker users can't set it: the column grants don't list it.

alter table public.eda_orders add column confirmed_at timestamptz;
