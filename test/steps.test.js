// The order timeline: which step an order is on, and moving forward and back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finish, reopened, timeline } from '../src/steps.js';

const fresh = { status: 'new', details_checked: false, deposit_paid: false, balance_paid: false, balance_asked: false, created_at: '2026-12-28T10:00:00Z', done_at: null };
const invoice = { number: 1001, issued_on: '2026-12-28', price: 90, postage: 8, deposit: 49, deposit_paid_on: null, balance_paid_on: null, cancelled: false };

// What the database does to an invoice when its order is saved.
const follow = (bill, order) => ({ ...bill, deposit_paid_on: order.deposit_paid ? '2026-12-29' : null, balance_paid_on: order.balance_paid ? '2026-12-30' : null });

function walk(bill) {
  let order = fresh;
  const seen = [];
  for (let step = timeline(order, bill).current; step; step = timeline(order, follow(bill, order)).current) {
    seen.push(step);
    const next = { ...order, ...finish[step](order) };
    const undone = { ...next, ...timeline(next, follow(bill, next)).undo };
    assert.equal(timeline(undone, follow(bill, undone)).current, step, `going back returns to ${step}`);
    order = next;
  }
  return seen;
}

test('an order goes through every step once, and each can be undone', () => {
  assert.deepEqual(walk(invoice), ['received', 'confirm', 'deposit', 'paint', 'ask', 'balance', 'post']);
});

test('without a deposit it is paid before painting', () => {
  assert.deepEqual(walk({ ...invoice, deposit: 0 }), ['received', 'confirm', 'balance', 'paint', 'post']);
});

test('a new order waits to be checked, then for its invoice', () => {
  assert.deepEqual([timeline(fresh).current, timeline(fresh).undo], ['received', null]);
  assert.equal(timeline(fresh, invoice).current, 'received');
  assert.equal(timeline({ ...fresh, details_checked: true }).current, 'confirm');
  assert.equal(timeline({ ...fresh, status: 'accepted' }).current, 'confirm');
});

test('orders marked with the old boxes and menu land on a sensible step', () => {
  const at = (changes) => timeline({ ...fresh, ...changes }, follow(invoice, { ...fresh, ...changes })).current;
  assert.equal(at({ status: 'new', deposit_paid: true }), 'paint');
  assert.equal(at({ status: 'finished', deposit_paid: true }), 'ask');
  assert.equal(at({ status: 'finished', deposit_paid: true, balance_paid: true }), 'post');
  assert.equal(at({ status: 'drawing' }), 'deposit');
  assert.equal(at({ status: 'posted' }), null);
});

test('taking a late payment never moves the order back', () => {
  assert.deepEqual(finish.deposit({ ...fresh, status: 'finished' }), { deposit_paid: true });
});

test('a cancelled order reopens where it was', () => {
  assert.equal(reopened({ ...fresh, deposit_paid: true }, invoice).status, 'drawing');
  assert.equal(reopened(fresh, undefined).status, 'new');
});
