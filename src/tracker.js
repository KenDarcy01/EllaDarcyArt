import { supabase, PHOTO_BUCKET } from './supabase.js';
import { el, euro } from './dom.js';
import { describe } from './invoice.js';
import { photosDue, KEEP_PHOTOS_MONTHS } from './retention.js';
import { businessForm, invoiceActions, invoicePanel, preparePdf } from './invoice-panel.js';

const STATUSES = {
  new: 'New',
  accepted: 'Accepted',
  drawing: 'Painting', // the saved value stays 'drawing'
  finished: 'Finished',
  posted: 'Posted',
  cancelled: 'Cancelled',
};
const DONE = ['posted', 'cancelled'];
const FILTERS = { open: 'Open orders', ...STATUSES, all: 'All orders' };

const $ = (selector) => document.querySelector(selector);
const say = (text) => { $('#message').textContent = text; };

let orders = [];
let invoices = [];
let signedInAs = null;
const cards = new Map(); // order id to its card, so typing and open photos survive updates
const invoiceRows = new Map(); // invoice number to its row, for the same reason

$('#filter').append(...Object.entries(FILTERS).map(([value, label]) => el('option', { value }, label)));
$('#filter').addEventListener('change', show);

supabase.auth.onAuthStateChange((_event, session) => {
  const email = session?.user.email ?? null;
  if (email === signedInAs && email !== null) return; // a routine token refresh
  signedInAs = email;
  orders = [];
  invoices = [];
  cards.clear();
  invoiceRows.clear();
  $('#business').replaceChildren();
  $('#invoices').replaceChildren();
  $('#orders').replaceChildren();
  $('#board').hidden = true;
  $('#sign-in').hidden = Boolean(email);
  $('#sign-out').hidden = !email;
  if (!email) return say('Sign in to see orders.');
  say('Loading orders…');
  // Supabase asks that no other calls are made until this callback has returned.
  setTimeout(start);
});

$('#sign-in').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#sign-in button');
  button.disabled = true;
  say('Signing in…');
  const { error } = await supabase.auth.signInWithPassword({
    email: $('#email').value.trim(),
    password: $('#password').value,
  });
  button.disabled = false;
  if (!error) $('#password').value = '';
  else say(error.code === 'invalid_credentials' ? 'That email and password don\'t match.' : "Couldn't sign in. Check your connection and try again.");
});
$('#sign-out').addEventListener('click', () => supabase.auth.signOut({ scope: 'local' }));

// New orders appear when the page is opened again, and once a minute while it is showing.
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#board').hidden) load(); });
setInterval(() => { if (!document.hidden && !$('#board').hidden) load(); }, 60_000);

async function start() {
  const { data: isAdmin, error } = await supabase.rpc('eda_is_admin');
  if (error) {
    console.error(error);
    return say("Couldn't load orders. Reload the page to try again.");
  }
  if (!isAdmin) return say(`${signedInAs} doesn't have access to orders. Sign out and use another account, or ask for this one to be added.`);
  $('#business').replaceChildren(businessForm());
  await load();
  preparePdf();
}

async function load() {
  const email = signedInAs;
  const [{ data, error }, made] = await Promise.all([
    supabase.from('eda_orders').select('*').order('created_at', { ascending: false }),
    supabase.from('eda_invoices').select('*').order('number', { ascending: false }),
  ]);
  if (email !== signedInAs) return;
  if (error || made.error) {
    console.error(error ?? made.error);
    return say("Couldn't load the latest orders. Reload the page to try again.");
  }
  orders = data;
  invoices = made.data;
  $('#board').hidden = false;
  show();
}

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

function show() {
  const filter = $('#filter').value;
  const shown = orders.filter(({ status }) =>
    filter === 'all' || (filter === 'open' ? !DONE.includes(status) : status === filter));

  const waiting = orders.filter(({ status }) => status === 'new').length;
  say(orders.length === 0 ? 'No orders yet.'
    : `${waiting === 0 ? 'No' : waiting} new ${waiting === 1 ? 'order' : 'orders'} to answer.`);

  for (const id of cards.keys()) if (!orders.some((order) => order.id === id)) cards.delete(id);
  const nodes = shown.map((order) => {
    if (!cards.has(order.id)) cards.set(order.id, makeCard(order));
    const card = cards.get(order.id);
    card.refresh(order, invoices.find((invoice) => invoice.order_id === order.id));
    return card.node;
  });
  // Only touch the page when the list itself changed, so a field being typed in keeps focus.
  const list = $('#orders');
  if (nodes.length !== list.children.length || nodes.some((node, i) => node !== list.children[i])) {
    list.replaceChildren(...nodes);
  }
  showInvoices();
}

// Every invoice ever made, including those whose order has been deleted.
function showInvoices() {
  $('#all-invoices').hidden = invoices.length === 0;
  const rows = invoices.map((invoice) => {
    if (!invoiceRows.has(invoice.number)) {
      const text = el('p', {});
      const actions = invoiceActions();
      invoiceRows.set(invoice.number, { text, actions, node: el('li', {}, text, actions.node) });
    }
    const row = invoiceRows.get(invoice.number);
    const { number, total, summary } = describe(invoice);
    row.text.textContent = `${number}, ${invoice.customer_name}, ${euro(total)}. ${summary}.`;
    row.actions.refresh(invoice);
    return row.node;
  });
  const list = $('#invoices');
  if (rows.length !== list.children.length || rows.some((node, i) => node !== list.children[i])) list.replaceChildren(...rows);
}

async function listPhotos(orderId) {
  const files = check(await supabase.storage.from(PHOTO_BUCKET).list(orderId));
  return files.map(({ name }) => `${orderId}/${name}`).sort();
}

function makeCard(order) {
  const problem = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const attempt = async (action, failure = "That didn't save. Check your connection and try again.") => {
    problem.hidden = true;
    try {
      await action();
    } catch (error) {
      console.error(error);
      problem.textContent = failure;
      problem.hidden = false;
    }
  };
  const save = (changes) => attempt(async () => {
    check(await supabase.from('eda_orders').update(changes).eq('id', order.id));
    Object.assign(orders.find(({ id }) => id === order.id) ?? {}, changes);
    if (!('artist_notes' in changes) && invoices.some((invoice) => invoice.order_id === order.id)) {
      // The database dates the invoice when a payment is ticked, so fetch it again.
      const latest = check(await supabase.from('eda_invoices').select('*').eq('order_id', order.id).single());
      invoices = invoices.map((invoice) => (invoice.order_id === order.id ? latest : invoice));
    }
    show();
  });

  const status = el('select', { 'aria-label': `Status of ${order.id}` },
    ...Object.entries(STATUSES).map(([value, label]) => el('option', { value }, label)));
  status.addEventListener('change', () => save({ status: status.value }));

  const deposit = el('input', { type: 'checkbox' });
  deposit.addEventListener('change', () => save({ deposit_paid: deposit.checked }));
  const balance = el('input', { type: 'checkbox' });
  balance.addEventListener('change', () => save({ balance_paid: balance.checked }));

  const notes = el('textarea', { rows: 2, value: order.artist_notes });
  notes.addEventListener('change', () => save({ artist_notes: notes.value }));

  const invoicing = invoicePanel(order, (saved) => {
    invoices = [saved, ...invoices.filter(({ number }) => number !== saved.number)].sort((a, b) => b.number - a.number);
    show();
  });

  const photos = el('div', { class: 'tracker-photos' });
  const photoButton = el('button', { class: 'quiet', type: 'button' },
    order.photo_count === 1 ? 'Show photo' : `Show ${order.photo_count} photos`);
  photoButton.addEventListener('click', () => attempt(async () => {
    photoButton.disabled = true;
    try {
      const paths = await listPhotos(order.id);
      if (paths.length === 0) throw new Error('No photos arrived with this order');
      const signed = check(await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600));
      photos.replaceChildren(...signed.map(({ signedUrl }, index) =>
        el('a', { href: signedUrl, target: '_blank', rel: 'noopener', title: 'Open full size' },
          el('img', { src: signedUrl, alt: `Photo ${index + 1} for ${order.pet_names}` }))));
      if (paths.length < order.photo_count) {
        photos.after(el('p', { class: 'hint' }, `${paths.length} of ${order.photo_count} photos arrived. Ask the customer for the rest.`));
      }
      photoButton.remove();
    } finally {
      photoButton.disabled = false;
    }
  }, "Couldn't open the photos. They may not have arrived with the order."));

  // Customers are told their photos go three months after the order is finished.
  const tidy = el('div', { class: 'tidy', hidden: true });
  let photoCheck = 'not due'; // then 'checking', 'due' or 'gone'
  const photosGone = () => {
    photoCheck = 'gone';
    photos.replaceChildren();
    photoButton.remove();
    tidy.replaceChildren(el('p', { class: 'hint' }, "The customer's photos have been deleted."));
    tidy.hidden = false;
  };
  const checkPhotos = (latest) => {
    if (photoCheck !== 'not due' || !photosDue(latest)) return;
    photoCheck = 'checking';
    attempt(async () => {
      if ((await listPhotos(order.id)).length === 0) return photosGone();
      photoCheck = 'due';
      const clear = el('button', { class: 'quiet danger', type: 'button' }, 'Delete photos');
      let sure = false;
      clear.addEventListener('click', () => {
        if (!sure) {
          sure = true;
          clear.textContent = 'Delete these photos for good?';
          setTimeout(() => { sure = false; clear.textContent = 'Delete photos'; }, 5000);
          return;
        }
        attempt(async () => {
          const paths = await listPhotos(order.id);
          if (paths.length) check(await supabase.storage.from(PHOTO_BUCKET).remove(paths));
          photosGone();
        }, "The photos weren't deleted. Check your connection and try again.");
      });
      tidy.replaceChildren(
        el('p', {}, `This order finished more than ${KEEP_PHOTOS_MONTHS} months ago, so the customer's photos are due to be deleted.`),
        clear);
      tidy.hidden = false;
    }, "Couldn't check whether this order's photos are due to be deleted.").then(() => {
      if (photoCheck === 'checking') photoCheck = 'not due'; // it failed, so try again at the next refresh
    });
  };
  checkPhotos(order);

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
      const paths = await listPhotos(order.id);
      if (paths.length) check(await supabase.storage.from(PHOTO_BUCKET).remove(paths));
      check(await supabase.from('eda_orders').delete().eq('id', order.id));
      orders = orders.filter(({ id }) => id !== order.id);
      show();
    });
  });

  const row = (label, value) => (value ? [el('dt', {}, label), el('dd', {}, value)] : []);
  const date = (value) => value.toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });

  const node = el('li', { class: 'order-card' },
    el('div', { class: 'order-top' },
      el('div', {}, el('h2', {}, order.pet_names), el('p', { class: 'hint' }, `${order.id}, ${date(new Date(order.created_at))}`)),
      status),
    el('dl', {},
      ...row('Portrait', `${order.size}, ${order.pets === 1 ? '1 pet' : `${order.pets} pets`}`),
      ...row('Price', order.price == null ? 'Not set when ordered' : euro(order.price)),
      ...row('Needed by', order.needed_by && date(new Date(`${order.needed_by}T12:00:00`))),
      ...row('Customer', order.name),
      ...row('Email', el('a', { href: `mailto:${order.email}?subject=${encodeURIComponent(`Your pet portrait, order ${order.id}`)}` }, order.email)),
      ...row('Contact', order.contact),
      ...row('Post to', order.address),
      ...row('Their notes', order.notes),
      ...row('Can be shown online', order.may_share ? 'Yes' : 'No')),
    el('div', { class: 'paid' },
      el('label', { class: 'check' }, deposit, el('span', {}, 'Deposit paid')),
      el('label', { class: 'check' }, balance, el('span', {}, 'Balance paid'))),
    invoicing.node,
    photoButton, photos, tidy,
    el('label', { class: 'field' }, el('span', { class: 'label' }, 'Your notes'), notes),
    problem, remove);

  return {
    node,
    refresh(latest, invoice) {
      status.value = latest.status;
      deposit.checked = latest.deposit_paid;
      balance.checked = latest.balance_paid;
      if (document.activeElement !== notes) notes.value = latest.artist_notes;
      invoicing.refresh(invoice);
      checkPhotos(latest);
    },
  };
}
