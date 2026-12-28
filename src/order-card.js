// One order in the tracker: a timeline with one main button for the step it is on.
// Everything that isn't part of the current step is folded away below it.
import { site } from './config.js';
import { supabase, PHOTO_BUCKET } from './supabase.js';
import { el, euro } from './dom.js';
import { describe, longDate, money } from './invoice.js';
import { invoiceForm, pdfButton, sendButton } from './invoice-panel.js';
import { photosDue, KEEP_PHOTOS_MONTHS } from './retention.js';
import { finish, reopened, timeline } from './steps.js';

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const shortDate = (value) => new Date(value.length === 10 ? `${value}T12:00:00` : value)
  .toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });
const petCount = (pets) => (pets === 1 ? '1 pet' : `${pets} pets`);

async function listPhotos(orderId) {
  const files = check(await supabase.storage.from(PHOTO_BUCKET).list(orderId));
  return files.map(({ name }) => `${orderId}/${name}`).sort();
}

async function deletePhotos(orderId) {
  const paths = await listPhotos(orderId);
  if (paths.length) check(await supabase.storage.from(PHOTO_BUCKET).remove(paths));
}

// changed: { order(id, changes), invoice(saved), removed(id) }
export function makeCard(order, changed) {
  let latest = order;
  let invoice;
  let editing = false;
  let drawn = '';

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
    if (Object.keys(changes).length === 0) return;
    check(await supabase.from('eda_orders').update(changes).eq('id', order.id));
    changed.order(order.id, changes);
    if (invoice && !('artist_notes' in changes)) {
      // The database dates the invoice when a payment is saved, so fetch it again.
      changed.invoice(check(await supabase.from('eda_invoices').select('*').eq('order_id', order.id).single()));
    }
  });

  const action = (label, onClick, style = 'quiet') => {
    const button = el('button', { class: style, type: 'button' }, label);
    button.addEventListener('click', async () => {
      button.disabled = true;
      await onClick();
      button.disabled = false;
    });
    return button;
  };
  const main = (label, onClick) => action(label, onClick, 'button');
  // For things that can't be undone: the first tap asks, the second does it.
  const careful = (label, question, onClick) => {
    let sure = false;
    const button = action(label, () => {
      if (sure) return onClick();
      sure = true;
      button.textContent = question;
      setTimeout(() => { sure = false; button.textContent = label; }, 5000);
    }, 'quiet danger');
    return button;
  };
  const text = (...parts) => el('p', {}, ...parts);
  const actions = (...buttons) => el('div', { class: 'step-actions' }, ...buttons);
  const edit = (on) => { editing = on; draw(); };
  const form = () => invoiceForm(latest, invoice, {
    onSaved(saved) {
      editing = false;
      drawn = ''; // redraw even if nothing was changed, to close the form
      changed.invoice(saved);
    },
    onClose: () => edit(false),
  });

  // What the current step shows
  const bodies = {
    confirm() {
      if (!invoice) {
        return [
          text(`Check the photo and details below, then make the invoice. It confirms the price and asks for the deposit.`),
          editing ? form() : actions(main('Make the invoice', () => edit(true))),
        ];
      }
      if (editing) return [form()];
      const { number, total, due, dueLabel } = describe(invoice);
      return [
        text(`Invoice ${number} is ready: ${money(total)} in total, with a ${dueLabel} of ${money(due)} to pay now.`),
        sendButton(invoice, 'the invoice', { onSent: () => save(finish.confirm(latest)) }),
        actions(action('Change it', () => edit(true))),
      ];
    },
    deposit() {
      return [
        text(`Waiting for ${money(describe(invoice).deposit)} from ${latest.name}. Press this when the money is in your account.`),
        actions(main('Deposit received', () => save(finish.deposit(latest)))),
      ];
    },
    paint() {
      return [
        ...(invoice?.ready_on ? [text(`You said it would be ready around ${longDate(invoice.ready_on, { day: 'numeric', month: 'long' })}.`)] : []),
        actions(main('Portrait finished', () => save(finish.paint(latest)))),
      ];
    },
    ask() {
      return [
        text(`Send the invoice again, now asking for the ${money(describe(invoice).balance)} balance. Attach a picture of the finished portrait too.`),
        sendButton(invoice, 'the invoice', { onSent: () => save(finish.ask(latest)) }),
        actions(action('They’ve already paid', () => save(finish.balance(latest)))),
      ];
    },
    balance() {
      const { balance, dueLabel } = describe(invoice);
      return [
        text(`Waiting for ${money(balance)} from ${latest.name}. Press this when the money is in your account.`),
        actions(main(dueLabel === 'payment' ? 'Payment received' : 'Balance received', () => save(finish.balance(latest)))),
      ];
    },
    post() {
      return [
        text('It’s all paid. Post it to:'),
        el('p', { class: 'post-to' }, `${latest.name}\n${latest.address}`),
        actions(main('Mark as posted', () => save(finish.post(latest)))),
        sendButton(invoice, 'the receipt', { quiet: true }),
      ];
    },
  };

  const steps = el('div', {});
  const more = el('div', { class: 'part-actions' });
  const moreSlot = el('div', {});

  function draw() {
    const { steps: list, current, undo } = timeline(latest, invoice);
    const cancelled = latest.status === 'cancelled';
    const inMore = editing && current !== 'confirm';
    if (editing && !inMore) moreSlot.replaceChildren();

    steps.replaceChildren(...(cancelled
      ? [el('p', { class: 'closed' }, 'This order is cancelled. Any refund is made from your own account.')]
      : [el('ol', { class: 'timeline' }, ...list.map((step, index) => el('li', {
        class: step.state, ...(step.state === 'now' ? { 'aria-current': 'step' } : {}),
      },
      el('span', { class: 'dot', 'aria-hidden': 'true' }, step.state === 'done' ? '✓' : String(index + 1)),
      el('h3', {}, step.state === 'done' ? step.doneTitle : step.title,
        ...(step.state === 'done' && step.when ? [' ', el('small', {}, shortDate(step.when))] : [])),
      step.state === 'now' ? el('div', { class: 'step-body' }, ...bodies[step.id]()) : null)))]));

    const changeable = invoice && !invoice.balance_paid_on && !cancelled && current !== 'confirm';
    more.replaceChildren(
      ...(invoice ? [pdfButton(invoice, `Download ${describe(invoice).title.toLowerCase()} PDF`)] : []),
      ...(changeable ? [action('Change the invoice', () => edit(!editing))] : []),
      ...(undo && !cancelled ? [action('Go back a step', () => save(undo))] : []),
      cancelled ? action('Open this order again', () => save(reopened(latest, invoice)))
        : latest.status === 'posted' ? '' : careful('Cancel order', 'Cancel this order?', () => save({ status: 'cancelled' })),
      careful('Delete order', 'Delete order and photos for good?', () => attempt(async () => {
        await deletePhotos(order.id);
        check(await supabase.from('eda_orders').delete().eq('id', order.id));
        changed.removed(order.id);
      })));
    moreSlot.replaceChildren(...(inMore && changeable ? [form()] : []));
  }

  // The customer's photos
  const photos = el('div', { class: 'tracker-photos' });
  const photoButton = action(order.photo_count === 1 ? 'Show photo' : `Show ${order.photo_count} photos`, () => attempt(async () => {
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
  const checkPhotos = () => {
    if (photoCheck !== 'not due' || !photosDue(latest)) return;
    photoCheck = 'checking';
    attempt(async () => {
      if ((await listPhotos(order.id)).length === 0) return photosGone();
      photoCheck = 'due';
      tidy.replaceChildren(
        el('p', {}, `This order finished more than ${KEEP_PHOTOS_MONTHS} months ago, so the customer's photos are due to be deleted.`),
        careful('Delete photos', 'Delete these photos for good?', () => attempt(async () => {
          await deletePhotos(order.id);
          photosGone();
        }, "The photos weren't deleted. Check your connection and try again.")));
      tidy.hidden = false;
    }, "Couldn't check whether this order's photos are due to be deleted.").then(() => {
      if (photoCheck === 'checking') photoCheck = 'not due'; // it failed, so try again at the next refresh
    });
  };

  const notes = el('textarea', { rows: 2, value: order.artist_notes });
  notes.addEventListener('change', () => save({ artist_notes: notes.value }));

  const row = (label, value) => (value ? [el('dt', {}, label), el('dd', {}, value)] : []);
  const node = el('li', { class: 'order-card' },
    el('h2', {}, order.pet_names),
    el('p', { class: 'hint' }, `${order.size}, ${petCount(order.pets)}, for ${order.name}`),
    tidy, steps, problem,
    el('details', { class: 'part', open: order.status === 'new' }, el('summary', {}, 'Photo and order details'),
      photoButton, photos,
      el('dl', {},
        ...row('Order', order.id),
        ...row('Price', order.price == null ? 'Not set when ordered' : euro(order.price)),
        ...row('Needed by', order.needed_by && longDate(order.needed_by)),
        ...row('Email', el('a', { href: `mailto:${order.email}?subject=${encodeURIComponent(`Your pet portrait, order ${order.id}`)}` }, order.email)),
        ...row('Contact', order.contact),
        ...row('Post to', order.address),
        ...row('Their notes', order.notes),
        ...row('Can be shown online', order.may_share ? 'Yes' : 'No')),
      el('label', { class: 'field' }, el('span', { class: 'label' }, `${site.artist}’s private notes`), notes)),
    el('details', { class: 'part' }, el('summary', {}, 'More options'), more, moreSlot));

  return {
    node,
    refresh(newest, newestInvoice) {
      latest = newest;
      invoice = newestInvoice;
      if (document.activeElement !== notes) notes.value = latest.artist_notes;
      checkPhotos();
      // Only redraw when something that shows here changed, so a form being filled in is left alone.
      const { status, deposit_paid, balance_paid, balance_asked } = latest;
      const now = JSON.stringify([status, deposit_paid, balance_paid, balance_asked, invoice]);
      if (now === drawn) return;
      drawn = now;
      draw();
    },
  };
}
