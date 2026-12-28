import test from 'node:test';
import assert from 'node:assert/strict';
import { photoMessage } from '../src/order-photos.js';

const now = new Date('2026-12-28T12:00:00Z');
const order = (changes) => ({ photo_count: 1, created_at: '2026-12-27T12:00:00Z', done_at: null, ...changes });

test('says nothing when every photo is there', () => {
  assert.equal(photoMessage(order(), 1, now), '');
  assert.equal(photoMessage(order({ photo_count: 3 }), 3, now), '');
});

test('says when photos are still arriving, missing or deleted', () => {
  assert.match(photoMessage(order({ created_at: '2026-12-28T11:55:00Z' }), 0, now), /still arriving/);
  assert.match(photoMessage(order(), 0, now), /didn’t arrive/);
  assert.match(photoMessage(order({ photo_count: 3 }), 2, now), /2 of 3 photos arrived/);
  assert.match(photoMessage(order({ done_at: '2026-09-01T12:00:00Z' }), 0, now), /have been deleted/);
});
