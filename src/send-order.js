import * as firestore from 'firebase/firestore/lite';
import { getDb } from './firebase.js';

const { writeBatch, doc, Bytes, serverTimestamp } = firestore;

// No I, O, 0 or 1, which are easy to mix up when read aloud.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newReference() {
  const random = crypto.getRandomValues(new Uint8Array(8));
  return `ED-${Array.from(random, (n) => LETTERS[n % LETTERS.length]).join('')}`;
}

// The order and its photos are saved together: either all of it arrives or none of it.
export async function sendOrder(order, images) {
  const db = await getDb(firestore);
  const reference = newReference();
  const batch = writeBatch(db);
  batch.set(doc(db, 'orders', reference), {
    ...order,
    photoCount: images.length,
    createdAt: serverTimestamp(),
    status: 'new',
    depositPaid: false,
    balancePaid: false,
    artistNotes: '',
  });
  images.forEach((image, index) => {
    batch.set(doc(db, 'orders', reference, 'photos', String(index)), { image: Bytes.fromUint8Array(image) });
  });
  await batch.commit();
  return reference;
}
