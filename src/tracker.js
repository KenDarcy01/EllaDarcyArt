import { supabase } from './supabase.js';
import { el, euro } from './dom.js';
import { describe } from './invoice.js';
import { businessForm, pdfButton, preparePdf } from './invoice-panel.js';
import { makeCard } from './order-card.js';
import { offerInstall } from './install.js';

const DONE = ['posted', 'cancelled'];
const FILTERS = { open: 'Open orders', posted: 'Posted', cancelled: 'Cancelled', all: 'All orders' };

const $ = (selector) => document.querySelector(selector);
const say = (text, failed = false) => {
  $('#message').textContent = text;
  $('#reload').hidden = !failed; // opened from the home screen, the page has no reload button of its own
};
$('#reload').addEventListener('click', () => location.reload());

let orders = [];
let invoices = [];
let signedInAs = null;
const cards = new Map(); // order id to its card, so typing and loaded photos survive updates
const invoiceRows = new Map(); // invoice number to its row, for the same reason

$('#filter').append(...Object.entries(FILTERS).map(([value, label]) => el('option', { value }, label)));
$('#filter').addEventListener('change', show);

offerInstall();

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
    return say("Couldn't load orders. Check your connection.", true);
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
    return say("Couldn't load the latest orders. Check your connection.", true);
  }
  orders = data;
  invoices = made.data;
  $('#board').hidden = false;
  show();
}

// Keeps the lists in line with what a card has just saved.
const changed = {
  order(id, changes) {
    Object.assign(orders.find((order) => order.id === id) ?? {}, changes);
    show();
  },
  invoice(saved) {
    invoices = [saved, ...invoices.filter(({ number }) => number !== saved.number)].sort((a, b) => b.number - a.number);
    show();
  },
  removed(id) {
    orders = orders.filter((order) => order.id !== id);
    show();
  },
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
    if (!cards.has(order.id)) cards.set(order.id, makeCard(order, changed));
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
    const key = JSON.stringify(invoice);
    if (invoiceRows.get(invoice.number)?.key !== key) {
      const { number, total, summary } = describe(invoice);
      invoiceRows.set(invoice.number, { key, node: el('li', {},
        el('p', {}, `${number}, ${invoice.customer_name}, ${euro(total)}. ${summary}.`), pdfButton(invoice, 'Download PDF')) });
    }
    return invoiceRows.get(invoice.number).node;
  });
  const list = $('#invoices');
  if (rows.length !== list.children.length || rows.some((node, i) => node !== list.children[i])) list.replaceChildren(...rows);
}
