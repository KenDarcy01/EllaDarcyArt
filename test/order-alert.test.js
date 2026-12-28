import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertEmail, ORDER_ID } from '../supabase/functions/eda-order-alert/message.js';
import { photosDue } from '../src/retention.js';

const settings = { to: 'orders@example.com', from: 'Orders <orders@example.com>', trackerUrl: 'https://example.com/orders/' };
const order = { id: 'ED-ABCDEFGH', size: 'Medium', pets: 2, pet_names: 'Biscuit and Bean', needed_by: '2027-02-14' };

test('the new-order email says what was ordered and links to the tracker', () => {
  const mail = alertEmail(order, settings);
  assert.equal(mail.subject, 'New order ED-ABCDEFGH: Biscuit and Bean');
  assert.deepEqual(mail.to, ['orders@example.com']);
  assert.match(mail.text, /Portrait: Medium, 2 pets/);
  assert.match(mail.text, /Needed by: 14 February 2027/);
  assert.match(mail.text, /https:\/\/example\.com\/orders\//);
});

test('the new-order email leaves out the customer and tidies what they typed', () => {
  const mail = alertEmail({
    ...order, pets: 1, needed_by: null, pet_names: `Rex\r\nBcc: someone@example.com ${'x'.repeat(200)}`,
    name: 'Test Customer', email: 'customer@example.com', address: '1 Test Street',
  }, settings);
  assert.doesNotMatch(mail.subject, /[\r\n]/);
  assert.ok(mail.subject.length < 110);
  assert.match(mail.text, /Portrait: Medium, 1 pet\n/);
  assert.match(mail.text, /Needed by: no date given/);
  assert.doesNotMatch(mail.text, /Test Customer|customer@example\.com|1 Test Street/);
});

test('only real order numbers are accepted', () => {
  assert.ok(ORDER_ID.test('ED-ABCDEFGH'));
  for (const bad of ['ED-ABCDEFG', 'ED-ABCDEFG1', 'ED-ABCDEFGH/0.jpg', 'ed-abcdefgh', '']) assert.ok(!ORDER_ID.test(bad), bad);
});

test('photos are due for deletion three months after an order is finished', () => {
  const now = new Date('2027-06-15T12:00:00Z');
  assert.equal(photosDue({ done_at: null }, now), false);
  assert.equal(photosDue({ done_at: '2027-03-16T12:00:00Z' }, now), false);
  assert.equal(photosDue({ done_at: '2027-03-15T11:00:00Z' }, now), true);
});
