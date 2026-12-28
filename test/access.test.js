// Runs the real migration in an in-memory Postgres and checks who can do what.
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ID = 'ED-ABCDEFGH';
const ADMIN = '00000000-0000-0000-0000-000000000001';
const OTHER_APP_USER = '00000000-0000-0000-0000-000000000002';
let db;

before(async () => {
  db = new PGlite();
  // The parts of Supabase the migration relies on, with the same open default
  // grants that a real project has.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema storage;
    grant usage on schema auth, storage, public to anon, authenticated;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (bucket_id text, name text, unique (bucket_id, name));
    alter table storage.objects enable row level security;
    grant all on storage.objects to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
  `);
  for (const file of readdirSync('supabase/migrations').sort()) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
  await db.query('insert into auth.users values ($1), ($2)', [ADMIN, OTHER_APP_USER]);
  await db.query('insert into public.eda_admins (user_id) values ($1)', [ADMIN]);
});

beforeEach(() => db.exec('delete from public.eda_orders; delete from public.eda_invoices; delete from public.eda_business; delete from storage.objects;'));

function as(role, uid, sql, params) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('test.uid', $1, true)", [uid ?? '']);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
const visitor = (sql, params) => as('anon', null, sql, params);
const outsider = (sql, params) => as('authenticated', OTHER_APP_USER, sql, params);
const admin = (sql, params) => as('authenticated', ADMIN, sql, params);

function order(who = visitor, changes = {}) {
  const row = {
    id: ID, name: 'Test Customer', email: 'customer@example.com', address: '1 Test Street',
    size: 'A4', pets: 1, pet_names: 'Biscuit', photo_count: 2, ...changes,
  };
  const keys = Object.keys(row);
  return who(`insert into public.eda_orders (${keys}) values (${keys.map((_, i) => `$${i + 1}`)})`, Object.values(row));
}
const upload = (who, name) =>
  who("insert into storage.objects (bucket_id, name) values ('eda-order-photos', $1)", [name]);
const refused = (promise) => assert.rejects(promise, /permission denied|row-level security|check constraint|duplicate key/);

test('a visitor can order and add the photos they said they would', async () => {
  await order();
  await upload(visitor, `${ID}/0.jpg`);
  await upload(visitor, `${ID}/1.jpg`);
});

test('visitors cannot read, change or delete orders or photos', async () => {
  await order();
  await upload(visitor, `${ID}/0.jpg`);
  await refused(visitor('select * from public.eda_orders'));
  await refused(visitor('update public.eda_orders set deposit_paid = true'));
  await refused(visitor('delete from public.eda_orders'));
  assert.equal((await visitor('select * from storage.objects')).rows.length, 0);
  assert.equal((await visitor('delete from storage.objects')).affectedRows, 0);
});

test('users of the other apps in this project cannot reach orders or photos', async () => {
  await order();
  await upload(visitor, `${ID}/0.jpg`);
  assert.equal((await outsider('select * from public.eda_orders')).rows.length, 0);
  assert.equal((await outsider('update public.eda_orders set deposit_paid = true')).affectedRows, 0);
  assert.equal((await outsider('delete from public.eda_orders')).affectedRows, 0);
  assert.equal((await outsider('select * from storage.objects')).rows.length, 0);
  assert.equal((await outsider('delete from storage.objects')).affectedRows, 0);
});

test('nobody can see the admin list or add themselves to it', async () => {
  for (const who of [visitor, outsider, admin]) {
    await refused(who('select * from public.eda_admins'));
    await refused(who('insert into public.eda_admins (user_id) values ($1)', [OTHER_APP_USER]));
  }
});

test('bad orders are refused', async () => {
  const bad = [
    { id: 'anything' }, { email: 'nope' }, { name: '' }, { pets: 0 }, { price: -5 }, { photo_count: 6 },
    { notes: 'x'.repeat(2001) }, { deposit_paid: true }, { balance_asked: true }, { details_checked: true }, { status: 'finished' }, { created_at: '2020-01-01' },
  ];
  for (const changes of bad) await refused(order(visitor, changes));
  await order();
  await refused(order());
});

test('photos are refused outside the slots of a recent order', async () => {
  await refused(upload(visitor, `${ID}/0.jpg`));
  await order();
  for (const name of [`${ID}/2.jpg`, `${ID}/0.png`, `${ID}/x/0.jpg`, '0.jpg', 'ED-ZZZZZZZZ/0.jpg']) {
    await refused(upload(visitor, name));
  }
  await db.exec("update public.eda_orders set created_at = now() - interval '2 hours'");
  await refused(upload(visitor, `${ID}/0.jpg`));
});

test('a flood of orders is stopped at 50 a day', async () => {
  await db.exec(`insert into public.eda_orders (id, name, email, address, size, pets, pet_names, photo_count)
    select 'ED-' || translate(lpad(n::text, 8, '0'), '01', 'AB'), 'x', 'x@x.x', 'x', 'A4', 1, 'x', 1
    from generate_series(1, 50) n`);
  await refused(order());
});

test('an admin can read, track and delete orders, but not rewrite what the customer sent', async () => {
  await order();
  await upload(visitor, `${ID}/0.jpg`);
  assert.equal((await admin('select * from public.eda_orders')).rows.length, 1);
  assert.equal((await admin('select * from storage.objects')).rows.length, 1);
  assert.equal((await admin("update public.eda_orders set status = 'drawing', details_checked = true, deposit_paid = true, balance_asked = true")).affectedRows, 1);
  await refused(admin("update public.eda_orders set address = 'Elsewhere'"));
  assert.equal((await admin('delete from storage.objects')).affectedRows, 1);
  assert.equal((await admin('delete from public.eda_orders')).affectedRows, 1);
});

const details = (who, name = 'Test Seller') =>
  who("insert into public.eda_business (legal_name, address) values ($1, '1 Test Street')", [name]);
const invoice = (who, { id = ID, price = 90, postage = 8, deposit = 49, link = '' } = {}) =>
  who('select * from public.eda_save_invoice($1, $2, $3, $4, $5, $6, $7)', [id, price, postage, deposit, '2027-01-11', 'Hi', link]);
const stored = async () => (await admin('select * from public.eda_invoices order by number')).rows;

test('only an admin can see or write invoices and business details', async () => {
  await order();
  await details(admin);
  await invoice(admin);
  for (const who of [visitor, outsider]) {
    await refused(details(who));
    await refused(invoice(who));
  }
  await refused(visitor('select * from public.eda_invoices'));
  await refused(visitor('select * from public.eda_business'));
  assert.equal((await outsider('select * from public.eda_invoices')).rows.length, 0);
  assert.equal((await outsider('select * from public.eda_business')).rows.length, 0);
  assert.equal((await outsider("update public.eda_business set legal_name = 'x'")).affectedRows, 0);
  // Not even an admin can get around the numbering or lose a tax record.
  await refused(admin('update public.eda_invoices set number = 5000'));
  await refused(admin('delete from public.eda_invoices'));
});

test('invoices are numbered in order, and changing one keeps its number', async () => {
  await details(admin);
  await order();
  await order(visitor, { id: 'ED-HGFEDCBA' });
  await invoice(admin);
  await refused(invoice(admin, { id: 'ED-HGFEDCBA', deposit: 98 }));
  await invoice(admin, { id: 'ED-HGFEDCBA' });
  await invoice(admin, { price: 100 });
  assert.deepEqual((await stored()).map(({ number, price }) => [number, Number(price)]), [[1001, 100], [1002, 90]]);
});

test('an invoice needs an order, business details and a safe payment link', async () => {
  await assert.rejects(invoice(admin), /no such order/);
  await order();
  await assert.rejects(invoice(admin), /business details missing/);
  await details(admin);
  await refused(invoice(admin, { link: 'javascript:alert(1)' }));
  await refused(invoice(admin, { price: 0, postage: 10, deposit: 5 }));
});

test('ticking payments dates the invoice, and a paid invoice is final', async () => {
  await order();
  await details(admin);
  await invoice(admin, { link: 'https://example.com/pay' });
  await admin("update public.eda_orders set artist_notes = 'x', status = 'accepted'");
  assert.equal((await stored())[0].pay_link, 'https://example.com/pay');

  await admin('update public.eda_orders set deposit_paid = true');
  let [row] = await stored();
  assert.ok(row.deposit_paid_on);
  assert.equal(row.balance_paid_on, null);
  assert.equal(row.pay_link, '');

  await invoice(admin, { price: 100, deposit: 10 });
  [row] = await stored();
  assert.deepEqual([Number(row.price), Number(row.deposit)], [100, 49]);

  await admin('update public.eda_orders set balance_paid = true');
  await assert.rejects(invoice(admin), /already paid/);
  await admin('delete from public.eda_orders');
  assert.equal((await stored()).length, 1);
});

test('the site keeps its own dates on an order, and nobody else can set them', async () => {
  await refused(order(visitor, { alerted_at: '2027-01-01' }));
  await refused(order(visitor, { done_at: '2027-01-01' }));
  await refused(order(visitor, { confirmed_at: '2027-01-01' }));
  await order();
  await refused(admin("update public.eda_orders set alerted_at = now()"));
  await refused(admin("update public.eda_orders set confirmed_at = now()"));
  await refused(admin("update public.eda_orders set done_at = now() - interval '1 year'"));

  const doneAt = async () => (await admin('select done_at from public.eda_orders')).rows[0].done_at;
  assert.equal(await doneAt(), null);
  await admin("update public.eda_orders set status = 'drawing'");
  assert.equal(await doneAt(), null);
  await admin("update public.eda_orders set status = 'posted'");
  const first = await doneAt();
  assert.ok(first instanceof Date);
  await admin("update public.eda_orders set status = 'cancelled'");
  assert.deepEqual(await doneAt(), first, 'moving between finished states keeps the first date');
  await admin("update public.eda_orders set status = 'finished'");
  assert.equal(await doneAt(), null, 'reopening an order clears the date');
});
