// What an invoice says at each stage, and that a PDF comes out for awkward input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { describe, emailDraft } from '../src/invoice.js';
import { drawInvoice } from '../src/invoice-pdf.js';

const invoice = {
  number: 1001, order_id: 'ED-SAMPLE22', issued_on: '2027-01-04',
  seller_name: 'Test Seller', seller_address: '1 Test Street\nDublin', payment_details: '',
  customer_name: 'Jane Sample', customer_email: 'jane@example.com', customer_address: '12 Example Road\nDublin',
  pet_names: 'Biscuit', size: 'A4', pets: 1, price: 90, postage: 8, deposit: 49,
  ready_on: '2027-01-11', note: 'Thank you!', pay_link: 'https://example.com/pay',
  deposit_paid_on: null, balance_paid_on: null, cancelled: false,
};
const files = {
  regular: readFileSync('src/fonts/dm-sans-400.ttf'), bold: readFileSync('src/fonts/dm-sans-700.ttf'),
  hand: readFileSync('src/fonts/shantell-sans-800.ttf'), logo: readFileSync('src/invoice-logo.png'),
};
const at = (changes) => describe({ ...invoice, ...changes });

test('it asks for the deposit, then the balance, then becomes a receipt', () => {
  assert.deepEqual([at({}).stage, at({}).due], ['deposit', 49]);
  const booked = { deposit_paid_on: '2027-01-04' };
  assert.deepEqual([at(booked).stage, at(booked).due], ['balance', 49]);
  const done = at({ ...booked, balance_paid_on: '2027-01-12' });
  assert.deepEqual([done.stage, done.due, done.title], ['paid', 0, 'Receipt']);
});

test('the balance alone does not settle an invoice with an unpaid deposit', () => {
  assert.equal(at({ balance_paid_on: '2027-01-12' }).stage, 'deposit');
});

test('amounts add up to the cent', () => {
  const { total, balance } = at({ price: 0.1, postage: 0.2, deposit: 0.15 });
  assert.equal(total, 0.3);
  assert.equal(balance, 0.15);
});

test('without a deposit there is one payment', () => {
  assert.equal(at({ deposit: 0 }).summary, '€98.00 payment due');
});

test('nothing is due on a cancelled invoice', () => {
  assert.equal(at({ cancelled: true }).due, 0);
  assert.doesNotMatch(emailDraft({ ...invoice, cancelled: true }), /example.com%2Fpay/);
});

test('customer text cannot add headers to the email', () => {
  const link = new URL(emailDraft({ ...invoice, customer_email: 'a@b.c?bcc=x@y.z', pet_names: 'Rex&bcc=x@y.z' }));
  assert.deepEqual([...link.searchParams.keys()], ['subject', 'body']);
});

test('a one-page PDF is made at every stage and for awkward text', async () => {
  const cases = [
    {}, { deposit_paid_on: '2027-01-04', balance_paid_on: '2027-01-12' }, { cancelled: true }, { deposit: 0, postage: 0, pay_link: '' },
    { customer_name: 'Zoë Łukasz 🐶', pet_names: '小白 & Biscuit', customer_address: 'x'.repeat(500), note: 'y '.repeat(150), payment_details: 'IBAN\n'.repeat(60) },
    { pay_link: 'https://example.com/a(b)c' },
  ];
  for (const changes of cases) {
    const pdf = await PDFDocument.load(await drawInvoice({ ...invoice, ...changes }, files));
    assert.equal(pdf.getPageCount(), 1);
  }
});
