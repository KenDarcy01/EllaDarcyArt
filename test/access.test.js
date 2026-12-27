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

beforeEach(() => db.exec('delete from public.eda_orders; delete from storage.objects;'));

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
    { notes: 'x'.repeat(2001) }, { deposit_paid: true }, { status: 'finished' }, { created_at: '2020-01-01' },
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
  assert.equal((await admin("update public.eda_orders set status = 'drawing', deposit_paid = true")).affectedRows, 1);
  await refused(admin("update public.eda_orders set address = 'Elsewhere'"));
  assert.equal((await admin('delete from storage.objects')).affectedRows, 1);
  assert.equal((await admin('delete from public.eda_orders')).affectedRows, 1);
});
