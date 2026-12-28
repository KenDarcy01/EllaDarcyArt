import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertEmail, confirmationEmail, ORDER_ID } from '../supabase/functions/eda-order-alert/message.js';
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

test("Ella's email says whether the customer has been told", () => {
  assert.match(alertEmail(order, { ...settings, customerTold: true }).text, /has been sent an automatic email/);
  assert.match(alertEmail(order, { ...settings, customerTold: false }).text, /has not been sent the automatic email yet/);
});

test("the customer's email uses the agreed words", () => {
  const mail = confirmationEmail(
    { ...order, name: 'Ken Example', email: 'customer@example.com', pets: 1, pet_names: 'Rocket', photo_count: 1 },
    { from: 'Ella <hello@example.com>' },
  );
  assert.deepEqual(mail.to, ['customer@example.com']);
  assert.equal(mail.subject, 'Your pet portrait request has arrived (ED-ABCDEFGH)');
  assert.match(mail.text, /^Hi Ken,\n\nThanks for your order! I've got your request for a Medium portrait of Rocket, and your photo has arrived safely\.\n/);
  assert.match(mail.text, /email you personally to confirm the price and finish date\. There's nothing to pay yet\./);
  assert.match(mail.text, /Ella x/);
});

test("the customer's email can't carry links or numbers that a visitor typed", () => {
  const mail = confirmationEmail({
    ...order, email: 'victim@example.com', photo_count: 3, size: 'http://evil.example/a',
    name: 'Win €1000 at https://evil.example/claim now', pet_names: 'call 0871234567 or visit www.evil.example\r\nBcc: x@example.com',
  }, { from: 'Ella <hello@example.com>' });
  const typed = mail.text.split('\n').slice(0, 3).join('\n'); // the greeting and the sentence that use what was typed
  assert.doesNotMatch(typed, /[0-9@/:.]\S/);
  assert.doesNotMatch(typed, /evil\.example|https?:|www\./);
  assert.match(typed, /^Hi Win,/);
  assert.match(typed, /your 3 photos have arrived safely/);
  assert.ok(typed.length < 260, 'what was typed is cut short');
  const empty = confirmationEmail({ ...order, email: 'a@example.com', name: '123', pet_names: '...', size: '', photo_count: 1 }, { from: 'x' });
  assert.match(empty.text, /^Hi there,\n\nThanks for your order! I've got your request for a portrait of your pet, and your photo has/);
});

test('both emails have a branded version that keeps typed text as text', () => {
  const alert = alertEmail({ ...order, pet_names: '<b>Rex</b> & "Bean"' }, { ...settings, customerTold: true });
  assert.match(alert.html, /email-header\.png/);
  assert.match(alert.html, /href="https:\/\/example\.com\/orders\/"[^>]*>Open the order tracker</);
  assert.doesNotMatch(alert.html, /<b>Rex<\/b>/);
  const note = confirmationEmail({ ...order, name: 'Ken <script>', email: 'customer@example.com', photo_count: 1 }, { from: 'x' });
  assert.match(note.html, /Hi Ken,/);
  assert.doesNotMatch(note.html, /<script/);
  assert.match(note.html, /Ella x/);
});
