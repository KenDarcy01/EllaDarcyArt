import { supabase, PHOTO_BUCKET, photoPath } from './supabase.js';

// No I, O, 0 or 1, which are easy to mix up when read aloud.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newReference() {
  const random = crypto.getRandomValues(new Uint8Array(8));
  return `ED-${Array.from(random, (n) => LETTERS[n % LETTERS.length]).join('')}`;
}

export async function saveOrder(reference, order, photoCount) {
  const { error } = await supabase.from('eda_orders').insert({ id: reference, ...order, photo_count: photoCount });
  // A duplicate means an earlier try got through but its answer was lost on the way back.
  if (error && error.code !== '23505') throw error;
}

// Emails Ella that an order has come in and, once the photos are in, emails the
// customer to say it arrived. The order doesn't depend on either, and each goes
// out once per order, so it is safe to call more than once.
export function announceOrder(reference) {
  supabase.functions.invoke('eda-order-alert', { body: { id: reference } })
    .then(({ error }) => { if (error) console.error(error); }, console.error);
}

// Safe to call again after a failure: photos that already arrived are skipped.
export async function sendPhotos(reference, images) {
  const results = await Promise.all(images.map(async (image, index) => {
    const { error } = await supabase.storage
      .from(PHOTO_BUCKET)
      .upload(photoPath(reference, index), image, { contentType: 'image/jpeg' });
    const alreadyThere = error && (String(error.statusCode) === '409' || /already exists/i.test(error.message));
    return alreadyThere ? null : error;
  }));
  const failed = results.find(Boolean);
  if (failed) throw failed;
}
