import * as firestore from 'firebase/firestore';
import * as authSdk from 'firebase/auth';
import { getAdminAuth, getDb } from './firebase.js';
import { el, euro } from './dom.js';

const { collection, doc, getDocs, onSnapshot, orderBy, query, updateDoc, writeBatch } = firestore;
const { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } = authSdk;

const STATUSES = {
  new: 'New',
  accepted: 'Accepted',
  drawing: 'Drawing',
  finished: 'Finished',
  posted: 'Posted',
  cancelled: 'Cancelled',
};
const DONE = ['posted', 'cancelled'];
const FILTERS = { open: 'Open orders', ...STATUSES, all: 'All orders' };

const $ = (selector) => document.querySelector(selector);
const say = (text) => { $('#message').textContent = text; };

let db;
let orders = [];
let stopListening = () => {};
const cards = new Map(); // order id to its card, so typing and open photos survive updates

$('#filter').append(...Object.entries(FILTERS).map(([value, label]) => el('option', { value }, label)));
$('#filter').addEventListener('change', show);

start().catch((error) => {
  console.error(error);
  say("Couldn't connect. Check your connection and reload the page.");
});

async function start() {
  const auth = await getAdminAuth(authSdk);
  db = await getDb(firestore);

  $('#sign-in').addEventListener('click', async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      console.error(error);
      say("Sign-in didn't finish. Try again, and allow pop-ups if your browser asks.");
    }
  });
  $('#sign-out').addEventListener('click', () => signOut(auth));

  onAuthStateChanged(auth, (user) => {
    stopListening();
    orders = [];
    cards.clear();
    $('#orders').replaceChildren();
    $('#board').hidden = true;
    $('#sign-in').hidden = Boolean(user);
    $('#sign-out').hidden = !user;
    if (!user) return say('Sign in to see orders.');

    say('Loading orders…');
    stopListening = onSnapshot(
      query(collection(db, 'orders'), orderBy('createdAt', 'desc')),
      (snapshot) => {
        orders = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        $('#board').hidden = false;
        show();
      },
      (error) => {
        console.error(error);
        $('#board').hidden = true;
        say(error.code === 'permission-denied'
          ? `${user.email} doesn't have access to orders. Sign out and use another account, or ask for this one to be added.`
          : "Couldn't load orders. Reload the page to try again.");
      },
    );
  });
}

function show() {
  const filter = $('#filter').value;
  const shown = orders.filter(({ status }) =>
    filter === 'all' || (filter === 'open' ? !DONE.includes(status) : status === filter));

  const waiting = orders.filter(({ status }) => status === 'new').length;
  say(orders.length === 0 ? 'No orders yet. New ones appear here on their own.'
    : `${waiting === 0 ? 'No' : waiting} new ${waiting === 1 ? 'order' : 'orders'} to answer.`);

  for (const id of cards.keys()) if (!orders.some((order) => order.id === id)) cards.delete(id);
  const nodes = shown.map((order) => {
    if (!cards.has(order.id)) cards.set(order.id, makeCard(order));
    const card = cards.get(order.id);
    card.refresh(order);
    return card.node;
  });
  // Only touch the page when the list itself changed, so a field being typed in keeps focus.
  const list = $('#orders');
  if (nodes.length !== list.children.length || nodes.some((node, i) => node !== list.children[i])) {
    list.replaceChildren(...nodes);
  }
}

function makeCard(order) {
  const problem = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const attempt = async (action) => {
    problem.hidden = true;
    try {
      await action();
    } catch (error) {
      console.error(error);
      problem.textContent = "That didn't save. Check your connection and try again.";
      problem.hidden = false;
    }
  };
  const save = (changes) => attempt(() => updateDoc(doc(db, 'orders', order.id), changes));

  const status = el('select', { 'aria-label': `Status of ${order.id}` },
    ...Object.entries(STATUSES).map(([value, label]) => el('option', { value }, label)));
  status.addEventListener('change', () => save({ status: status.value }));

  const deposit = el('input', { type: 'checkbox' });
  deposit.addEventListener('change', () => save({ depositPaid: deposit.checked }));
  const balance = el('input', { type: 'checkbox' });
  balance.addEventListener('change', () => save({ balancePaid: balance.checked }));

  const notes = el('textarea', { rows: 2, value: order.artistNotes ?? '' });
  notes.addEventListener('change', () => save({ artistNotes: notes.value }));

  const photos = el('div', { class: 'tracker-photos' });
  const photoButton = el('button', { class: 'quiet', type: 'button' },
    order.photoCount === 1 ? 'Show photo' : `Show ${order.photoCount} photos`);
  photoButton.addEventListener('click', () => attempt(async () => {
    photoButton.disabled = true;
    try {
      const snapshot = await getDocs(collection(db, 'orders', order.id, 'photos'));
      photos.replaceChildren(...snapshot.docs.map((photo) => {
        const url = URL.createObjectURL(new Blob([photo.data().image.toUint8Array()], { type: 'image/jpeg' }));
        const name = `${order.id}-${Number(photo.id) + 1}.jpg`;
        return el('a', { href: url, download: name, title: 'Download' },
          el('img', { src: url, alt: `Photo ${Number(photo.id) + 1} for ${order.petNames}` }));
      }));
      photoButton.remove();
    } finally {
      photoButton.disabled = false;
    }
  }));

  const remove = el('button', { class: 'quiet danger', type: 'button' }, 'Delete order');
  let armed = false;
  remove.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      remove.textContent = 'Delete order and photos for good?';
      setTimeout(() => { armed = false; remove.textContent = 'Delete order'; }, 5000);
      return;
    }
    attempt(async () => {
      const snapshot = await getDocs(collection(db, 'orders', order.id, 'photos'));
      const batch = writeBatch(db);
      snapshot.docs.forEach((photo) => batch.delete(photo.ref));
      batch.delete(doc(db, 'orders', order.id));
      await batch.commit();
    });
  });

  const row = (label, value) => (value ? [el('dt', {}, label), el('dd', {}, value)] : []);
  const date = (value) => value?.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });

  const node = el('li', { class: 'order-card' },
    el('div', { class: 'order-top' },
      el('div', {}, el('h2', {}, order.petNames), el('p', { class: 'hint' }, `${order.id}, ${date(order.createdAt?.toDate()) ?? 'just now'}`)),
      status),
    el('dl', {},
      ...row('Portrait', `${order.size}, ${order.pets === 1 ? '1 pet' : `${order.pets} pets`}`),
      ...row('Price', order.price == null ? 'Not set when ordered' : euro(order.price)),
      ...row('Needed by', order.neededBy && date(new Date(`${order.neededBy}T12:00:00`))),
      ...row('Customer', order.name),
      ...row('Email', el('a', { href: `mailto:${order.email}?subject=${encodeURIComponent(`Your pet portrait, order ${order.id}`)}` }, order.email)),
      ...row('Contact', order.contact),
      ...row('Post to', order.address),
      ...row('Their notes', order.notes),
      ...row('Can be shown online', order.mayShare ? 'Yes' : 'No')),
    el('div', { class: 'paid' },
      el('label', { class: 'check' }, deposit, el('span', {}, 'Deposit paid')),
      el('label', { class: 'check' }, balance, el('span', {}, 'Balance paid'))),
    photoButton, photos,
    el('label', { class: 'field' }, el('span', { class: 'label' }, 'Your notes'), notes),
    problem, remove);

  return {
    node,
    refresh(latest) {
      status.value = latest.status;
      deposit.checked = latest.depositPaid;
      balance.checked = latest.balancePaid;
      if (document.activeElement !== notes) notes.value = latest.artistNotes ?? '';
    },
  };
}
