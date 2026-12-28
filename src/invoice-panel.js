// The invoice parts of the order tracker.
import { depositShare, site } from './config.js';
import { supabase } from './supabase.js';
import { el } from './dom.js';
import { defaultNote, describe, emailDraft } from './invoice.js';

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

// "Make PDF", which turns into "Share" and "Download". Sharing needs its own tap,
// because phones only open the share sheet straight after one.
export function invoiceActions() {
  let invoice;
  let madeFrom = '';
  let url;
  const problem = problemLine();
  const make = el('button', { class: 'button', type: 'button' }, 'Make PDF');
  const ready = el('span', { class: 'invoice-actions', hidden: true });
  const email = el('a', {}, 'Write email');
  const node = el('div', {}, el('div', { class: 'invoice-actions' }, make, ready, email), problem.node);

  make.addEventListener('click', async () => {
    const source = JSON.stringify(invoice);
    problem.clear();
    make.disabled = true;
    make.textContent = 'Making PDF…';
    try {
      const { makeInvoiceFile } = await import('./invoice-files.js');
      const file = await makeInvoiceFile(invoice);
      if (source !== madeFrom) return; // the invoice changed in the meantime
      url = URL.createObjectURL(file);
      const download = el('a', { href: url, download: file.name }, 'Download PDF');
      if (navigator.canShare?.({ files: [file] })) {
        const share = el('button', { class: 'button', type: 'button' }, 'Share PDF');
        share.addEventListener('click', () => navigator.share({ files: [file] }).catch((error) => {
          if (error.name !== 'AbortError') problem.show("Couldn't open sharing. Use Download PDF instead.");
        }));
        ready.replaceChildren(share, download);
      } else {
        download.className = 'button';
        ready.replaceChildren(download);
      }
      ready.hidden = false;
      make.hidden = true;
    } catch (error) {
      console.error(error);
      problem.show("Couldn't make the PDF. Reload the page and try again.");
      const reload = el('button', { class: 'quiet', type: 'button' }, 'Reload page');
      reload.addEventListener('click', () => location.reload());
      problem.node.append(' ', reload);
    } finally {
      make.disabled = false;
      make.textContent = 'Make PDF';
    }
  });

  return {
    node,
    refresh(latest) {
      const source = JSON.stringify(latest);
      if (source === madeFrom) return;
      // The details changed, so a PDF made earlier is out of date.
      madeFrom = source;
      invoice = latest;
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      make.hidden = false;
      ready.hidden = true;
      email.href = emailDraft(latest);
    },
  };
}

export function invoicePanel(order, onSaved) {
  let invoice;
  const heading = el('h3', {}, 'Invoice');
  const summary = el('p', { class: 'hint' });
  const actions = invoiceActions();
  const open = el('button', { class: 'button', type: 'button' }, 'Make invoice');
  const slot = el('div', {});
  const node = el('section', { class: 'invoice' }, heading, summary, actions.node, open, slot);

  open.addEventListener('click', () => {
    if (slot.firstChild) return slot.replaceChildren();
    slot.replaceChildren(form());
    slot.querySelector('input').focus();
  });

  function form() {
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

    const node = el('form', { noValidate: true },
      el('div', { class: 'amounts' }, field('Price €', price), field('Postage €', postage), field('Deposit €', deposit)),
      field('Ready around', readyOn),
      field(`Note from ${site.artist}`, note),
      field('Card payment link', payLink, `Optional. A link for the ${depositPaid ? 'balance' : 'deposit'}, such as one from Stripe.`),
      problem.node, save);

    node.addEventListener('submit', async (event) => {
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
      slot.replaceChildren();
      onSaved(data);
    });
    return node;
  }

  return {
    node,
    refresh(latest) {
      invoice = latest;
      actions.node.hidden = !invoice;
      summary.hidden = !invoice;
      open.className = invoice ? 'quiet' : 'button';
      open.textContent = invoice ? 'Change invoice' : 'Make invoice';
      open.hidden = Boolean(invoice?.balance_paid_on || invoice?.cancelled);
      if (open.hidden) slot.replaceChildren();
      if (!invoice) return;
      const info = describe(invoice);
      heading.textContent = `${info.title} ${info.number}`;
      summary.textContent = info.summary;
      actions.refresh(invoice);
    },
  };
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
