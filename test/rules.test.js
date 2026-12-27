import { after, before, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Bytes, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';

const ID = 'ED-ABCDEFGH';
let env;

const order = (changes = {}) => ({
  name: 'Test Customer', email: 'customer@example.com', contact: '', address: '1 Test Street', size: 'A4', pets: 1,
  petNames: 'Biscuit', price: null, neededBy: '', notes: '', mayShare: false, photoCount: 1,
  createdAt: serverTimestamp(), status: 'new', depositPaid: false, balancePaid: false, artistNotes: '', ...changes,
});
const photo = (size = 1000) => ({ image: Bytes.fromUint8Array(new Uint8Array(size)) });

const visitor = () => env.unauthenticatedContext().firestore();
const signedIn = (email, verified = true) =>
  env.authenticatedContext(email, { email, email_verified: verified }).firestore();
const artist = () => signedIn('artist@example.com');

function send(db, { id = ID, data = order(), photos = { 0: photo() } } = {}) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'orders', id), data);
  for (const [key, value] of Object.entries(photos)) batch.set(doc(db, 'orders', id, 'photos', key), value);
  return batch.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-elladarcyart',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'admins/artist@example.com'), {}));
});
after(() => env.cleanup());

test('a visitor can send an order with five full-size photos', async () => {
  const photos = Object.fromEntries([0, 1, 2, 3, 4].map((n) => [n, photo(1_000_000)]));
  await assertSucceeds(send(visitor(), { data: order({ photoCount: 5, price: 120 }), photos }));
});

test('visitors and other signed-in people cannot read orders or photos', async () => {
  await send(visitor());
  for (const db of [visitor(), signedIn('stranger@example.com'), signedIn('artist@example.com', false)]) {
    await assertFails(getDoc(doc(db, 'orders', ID)));
    await assertFails(getDocs(collection(db, 'orders')));
    await assertFails(getDoc(doc(db, 'orders', ID, 'photos', '0')));
    await assertFails(getDocs(collectionGroup(db, 'photos')));
  }
});

test('visitors cannot change, replace or delete an order', async () => {
  await send(visitor());
  await assertFails(updateDoc(doc(visitor(), 'orders', ID), { depositPaid: true }));
  await assertFails(send(visitor()));
  await assertFails(deleteDoc(doc(visitor(), 'orders', ID)));
});

test('bad orders are refused', async () => {
  const bad = [
    { depositPaid: true }, { status: 'finished' }, { email: 'nope' }, { name: '' }, { pets: 0 }, { extra: 'field' },
    { notes: 'x'.repeat(2001) }, { createdAt: new Date(0) }, { photoCount: 0 }, { price: -5 },
  ];
  for (const changes of bad) await assertFails(send(visitor(), { data: order(changes) }));
  await assertFails(send(visitor(), { id: 'anything' }));
});

test('photos are refused when too big, too many, or added to an existing order', async () => {
  await assertFails(send(visitor(), { photos: { 0: photo(1_000_001) } }));
  await assertFails(send(visitor(), { photos: { 5: photo() } }));
  await assertFails(setDoc(doc(visitor(), 'orders', ID, 'photos', '0'), photo()));
  await send(visitor());
  await assertFails(setDoc(doc(visitor(), 'orders', ID, 'photos', '1'), photo()));
});

test('the artist can read, track and delete orders, but not rewrite what the customer sent', async () => {
  await send(visitor());
  const db = artist();
  await assertSucceeds(getDocs(collection(db, 'orders')));
  await assertSucceeds(getDocs(collection(db, 'orders', ID, 'photos')));
  await assertSucceeds(updateDoc(doc(db, 'orders', ID), { status: 'drawing', depositPaid: true, artistNotes: 'Hi' }));
  await assertFails(updateDoc(doc(db, 'orders', ID), { address: 'Somewhere else' }));
  await assertSucceeds(deleteDoc(doc(db, 'orders', ID, 'photos', '0')));
  await assertSucceeds(deleteDoc(doc(db, 'orders', ID)));
});

test('nobody can make themselves an admin', async () => {
  await assertFails(setDoc(doc(signedIn('stranger@example.com'), 'admins/stranger@example.com'), {}));
  await assertFails(setDoc(doc(artist(), 'admins/friend@example.com'), {}));
});
