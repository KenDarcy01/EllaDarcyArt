// The customer's photos on an order. Tapping one opens it full size.
import { supabase, PHOTO_BUCKET } from './supabase.js';
import { el } from './dom.js';
import { photosDue } from './retention.js';

const LINK_SECONDS = 3600;
const RENEW_AFTER = 40 * 60_000; // links are renewed before they run out, as the tracker is often left open
const ARRIVING_FOR = 10 * 60_000; // photos are sent just after the order, so give them a moment

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

async function listPhotos(orderId) {
  const files = check(await supabase.storage.from(PHOTO_BUCKET).list(orderId));
  return files.map(({ name }) => `${orderId}/${name}`).sort();
}

export async function deletePhotos(orderId) {
  const paths = await listPhotos(orderId);
  if (paths.length) check(await supabase.storage.from(PHOTO_BUCKET).remove(paths));
}

// What to say when there are fewer photos than the customer sent, or none.
export function photoMessage(order, arrived, now = new Date()) {
  const { photo_count: expected } = order;
  if (arrived === 0 && photosDue(order, now)) return 'The customer’s photos have been deleted.';
  if (arrived >= expected) return '';
  if (now - new Date(order.created_at) < ARRIVING_FOR) return expected === 1 ? 'The photo is still arriving…' : 'The photos are still arriving…';
  if (arrived > 0) return `${arrived} of ${expected} photos arrived. Ask the customer for the rest.`;
  return expected === 1 ? 'The photo didn’t arrive. Ask the customer to email it.' : 'The photos didn’t arrive. Ask the customer to email them.';
}

// reminder: what to show once the photos are due to be deleted
export function orderPhotos(order, reminder) {
  const grid = (count, ...tiles) => el('div', { class: `order-photos of-${Math.min(count, 3)}` }, ...tiles);
  const node = el('div', { class: 'photo-area' }, grid(order.photo_count,
    ...Array.from({ length: order.photo_count }, () => el('span', { class: 'photo' }))));
  let latest = order;
  let shown = null; // the photos on the page: { paths, links, at }
  let busy = false;

  const hint = el('p', { class: 'hint' });
  const describe = (arrived) => {
    hint.textContent = photoMessage(latest, arrived)
      || (arrived === 1 ? 'Tap the photo to see it full size.' : 'Tap a photo to see it full size.');
  };

  function failed() {
    shown = null;
    const again = el('button', { class: 'quiet', type: 'button' }, 'Try again');
    again.addEventListener('click', () => { again.disabled = true; load(); });
    node.replaceChildren(el('p', { class: 'hint' }, 'Couldn’t load the photos. '), again);
  }

  function draw(paths, urls) {
    const links = urls.map((url, index) => {
      const img = el('img', { src: url, alt: `Photo ${index + 1} of ${order.pet_names}, open full size` });
      img.addEventListener('error', failed);
      return el('a', { class: 'photo', href: url, target: '_blank', rel: 'noopener' }, img);
    });
    node.replaceChildren(
      ...(paths.length && photosDue(latest) ? [reminder] : []),
      ...(links.length ? [grid(links.length, ...links)] : []),
      hint);
    describe(paths.length);
    shown = { paths, links, at: Date.now() };
  }

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const paths = await listPhotos(order.id);
      const signed = paths.length ? check(await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, LINK_SECONDS)) : [];
      const broken = signed.find(({ error }) => error);
      if (broken) throw new Error(broken.error);
      const urls = signed.map(({ signedUrl }) => signedUrl);
      if (shown && paths.length && String(paths) === String(shown.paths) && !photosDue(latest)) {
        // Same photos, so leave the pictures alone and only renew where a tap goes.
        shown.links.forEach((link, index) => { link.href = urls[index]; });
        shown.at = Date.now();
        describe(paths.length);
      } else draw(paths, urls);
    } catch (error) {
      console.error(error);
      if (!shown) failed();
    } finally {
      busy = false;
    }
  }

  return {
    node,
    load,
    // Called once a minute while the tracker is open
    refresh(newest) {
      latest = newest;
      const gone = shown?.paths.length === 0 && photosDue(latest);
      const missing = shown && shown.paths.length < order.photo_count;
      if (!shown || (missing && !gone) || Date.now() - shown.at > RENEW_AFTER) load();
    },
  };
}
