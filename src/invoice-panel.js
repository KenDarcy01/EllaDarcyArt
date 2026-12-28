// The invoice parts of the order tracker.
import { depositShare, site } from './config.js';
import { supabase } from './supabase.js';
import { el } from './dom.js';
import { defaultNote } from './invoice.js';

const field = (label, input, hint) => el('label', { class: 'field' },
  el('span', { class: 'label' }, label), hint ? el('span', { class: 'hint' }, hint) : null, input);

const amountInput = (value) => el('input', { type: 'text', inputMode: 'decimal', required: true, value });
const readAmount = (input) => {
  const text = input.value.trim().replace('€', '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
};
const plain = (amount) => Number(amount).toFixed(2).replace('.00', '');

function daysFromNow(days) {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

// Each deploy replaces the site's files, so a page left open can't fetch the PDF code
// afterwards. Fetching it as soon as orders are shown keeps such a page working.
export const preparePdf = () => import('./invoice-files.js').then(({ prepare }) => prepare())
  .catch((error) => console.warn('The PDF files will be fetched again when needed.', error));

function problemLine() {
  const node = el('p', { class: 'form-error', role: 'alert', hidden: true });
  return {
    node,
    show(text) { node.textContent = text; node.hidden = false; },
    clear() { node.hidden = true; },
  };
}

// Each PDF is made once and kept until its invoice changes.
const made = new Map();
function pdfFor(invoice) {
  const key = JSON.stringify(invoice);
  if (!made.has(key)) {
    made.set(key, import('./invoice-files.js').then(async ({ makeInvoiceFile }) => {
      const file = await makeInvoiceFile(invoice);
      return { file, url: URL.createObjectURL(file) };
    }));
    made.get(key).catch(() => made.delete(key));
  }
  return made.get(key);
}

function pdfFailed(problem, error) {
  console.error(error);
  problem.show("Couldn't make the PDF. Reload the page and try again.");
  const reload = el('button', { class: 'quiet', type: 'button' }, 'Reload page');
  reload.addEventListener('click', () => location.reload());
  problem.node.append(' ', reload);
}

// A button that downloads the invoice's PDF. The PDF is only made when it is wanted.
export function pdfButton(invoice, label) {
  const problem = problemLine();
  const button = el('button', { class: 'quiet', type: 'button' }, label);
  button.addEventListener('click', async () => {
    problem.clear();
    button.disabled = true;
    try {
      const { file, url } = await pdfFor(invoice);
      el('a', { href: url, download: file.name }).click();
    } catch (error) {
      pdfFailed(problem, error);
    } finally {
      button.disabled = false;
    }
  });
  return el('span', {}, button, problem.node);
}

// An email address with a button to copy it
export function copyable(address) {
  const copy = el('button', { class: 'quiet', type: 'button' }, 'Copy');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(address);
      copy.textContent = 'Copied';
    } catch (error) {
      console.error(error);
      copy.textContent = 'Press and hold the address to copy it';
    }
    setTimeout(() => { copy.textContent = 'Copy'; }, 2000);
  });
  return [el('strong', {}, address), ' ', copy];
}

// Hands over the PDF for the artist to send from her own email: the share sheet on a
// phone, a download on a computer. With onSent, it then asks whether it was sent.
export function sendButton(invoice, what, { onSent, quiet = false } = {}) {
  const problem = problemLine();
  const send = el('button', { class: quiet ? 'quiet' : 'button', type: 'button', disabled: true }, 'Getting the PDF ready…');
  const sent = el('button', { class: 'button', type: 'button', hidden: true }, 'Yes, it’s sent');
  const question = el('p', { hidden: true }, 'Have you sent it?');
  let pdf;
  let sharing;

  pdfFor(invoice).then((ready) => {
    pdf = ready;
    sharing = matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [pdf.file] });
    send.disabled = false;
    send.textContent = `${sharing ? 'Share' : 'Download'} ${what}`;
  }, (error) => { send.hidden = true; pdfFailed(problem, error); });

  send.addEventListener('click', async () => {
    problem.clear();
    if (sharing) {
      try {
        await navigator.share({ files: [pdf.file] });
      } catch (error) {
        if (error.name !== 'AbortError') problem.show("Couldn't open sharing. Try again.");
        return;
      }
    } else {
      el('a', { href: pdf.url, download: pdf.file.name }).click();
    }
    if (!onSent) return;
    question.hidden = false;
    sent.hidden = false;
    send.className = 'quiet';
  });
  sent.addEventListener('click', () => onSent());

  return el('div', { class: 'send' },
    ...(quiet ? [] : [el('p', {}, 'Email it to ', ...copyable(invoice.customer_email))]),
    question, el('div', { class: 'step-actions' }, sent, send), problem.node);
}

export function invoiceForm(order, invoice, { onSaved, onClose }) {
  const start = invoice ?? {
    price: order.price ?? '', postage: 0, deposit: null,
    ready_on: daysFromNow(7), note: defaultNote(order.pet_names), pay_link: '',
  };
  const price = amountInput(start.price === '' ? '' : plain(start.price));
  const postage = amountInput(plain(start.postage));
  const deposit = amountInput(start.deposit === null ? '' : plain(start.deposit));
  const readyOn = el('input', { type: 'date', value: start.ready_on ?? '' });
  const note = el('textarea', { rows: 3, maxLength: 300, value: start.note });
  const payLink = el('input', { type: 'url', placeholder: 'https://', value: start.pay_link });
  const problem = problemLine();
  const save = el('button', { class: 'button', type: 'submit' }, 'Save invoice');
  const close = el('button', { class: 'quiet', type: 'button' }, 'Close');
  close.addEventListener('click', () => onClose());

  const depositPaid = Boolean(invoice?.deposit_paid_on);
  deposit.disabled = depositPaid;
  let ownDeposit = start.deposit !== null;
  const suggest = () => {
    const half = Math.round((readAmount(price) + readAmount(postage)) * depositShare * 100) / 100;
    if (!ownDeposit) deposit.value = Number.isNaN(half) ? '' : plain(half);
  };
  suggest();
  price.addEventListener('input', suggest);
  postage.addEventListener('input', suggest);
  deposit.addEventListener('input', () => { ownDeposit = true; });

  const form = el('form', { class: 'invoice-form', noValidate: true },
    el('div', { class: 'amounts' }, field('Price €', price), field('Postage €', postage), field('Deposit €', deposit)),
    field('Ready around', readyOn),
    field(`Note from ${site.artist}`, note),
    el('details', { class: 'extra', open: Boolean(start.pay_link) }, el('summary', {}, 'Add a card payment link'),
      field('Card payment link', payLink, `Optional. A link for the ${depositPaid ? 'balance' : 'deposit'}.`)),
    problem.node, el('div', { class: 'step-actions' }, save, close));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    problem.clear();
    const [p, extra, d] = [price, postage, deposit].map(readAmount);
    if ([p, extra, d].some(Number.isNaN) || p <= 0) return problem.show('Enter each amount in euro, such as 45 or 45.50.');
    if (d >= p + extra) return problem.show('The deposit has to be less than the total.');
    const link = payLink.value.trim();
    if (link && !(/^https:\/\/\S+$/.test(link) && URL.canParse(link))) return problem.show('The payment link has to start with https://');

    save.disabled = true;
    const { data, error } = await supabase.rpc('eda_save_invoice', {
      p_order_id: order.id, p_price: p, p_postage: extra, p_deposit: d,
      p_ready_on: readyOn.value || null, p_note: note.value.trim(), p_pay_link: link,
    });
    save.disabled = false;
    if (error) {
      console.error(error);
      return problem.show(error.hint === 'business'
        ? 'First fill in "Your details for invoices" at the bottom of this page.'
        : "The invoice didn't save. Check your connection and try again.");
    }
    onSaved(data);
  });
  return form;
}

// Who the invoices are from. Stored in the database because the code is public.
export function businessForm() {
  const name = el('input', { type: 'text', maxLength: 100, required: true, autocomplete: 'name' });
  const address = el('textarea', { rows: 3, maxLength: 300, required: true });
  const payment = el('textarea', { rows: 3, maxLength: 300 });
  const problem = problemLine();
  const saved = el('p', { role: 'status', class: 'hint' });
  const save = el('button', { class: 'button', type: 'submit', disabled: true }, 'Save details');
  const form = el('form', {},
    field('Legal name', name, `The name of the person who runs ${site.name}.`),
    field('Business address', address),
    field('How to pay', payment, 'Optional. Printed on unpaid invoices, such as an IBAN for bank transfers.'),
    problem.node, save, saved);
  const node = el('details', { class: 'fold' }, el('summary', {}, 'Your details for invoices'), form);

  supabase.from('eda_business').select('legal_name, address, payment_details').maybeSingle().then(({ data, error }) => {
    if (error) {
      console.error(error);
      return problem.show("Couldn't load these details. Reload the page to try again.");
    }
    save.disabled = false;
    if (!data) { node.open = true; return; }
    name.value = data.legal_name;
    address.value = data.address;
    payment.value = data.payment_details;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    problem.clear();
    saved.textContent = '';
    if (!name.value.trim() || !address.value.trim()) return problem.show('Enter a name and an address.');
    save.disabled = true;
    const { error } = await supabase.from('eda_business').upsert({
      id: true, legal_name: name.value.trim(), address: address.value.trim(), payment_details: payment.value.trim(),
    });
    save.disabled = false;
    if (error) {
      console.error(error);
      return problem.show("That didn't save. Check your connection and try again.");
    }
    saved.textContent = 'Saved. Invoices you make or change from now on will use these details.';
  });
  return node;
}
