// One order in the tracker: a timeline with one main button for the step it is on.
// Everything that isn't part of the current step is folded away below it.
import { site } from './config.js';
import { supabase } from './supabase.js';
import { el, euro } from './dom.js';
import { describe, longDate, money } from './invoice.js';
import { copyable, invoiceForm, pdfButton, sendButton } from './invoice-panel.js';
import { deletePhotos, orderPhotos } from './order-photos.js';
import { KEEP_PHOTOS_MONTHS } from './retention.js';
import { finish, reopened, timeline } from './steps.js';

const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const shortDate = (value) => new Date(value.length === 10 ? `${value}T12:00:00` : value)
  .toLocaleDateString('en-IE', { day: 'numeric', month: 'short' });
const petCount = (pets) => (pets === 1 ? '1 pet' : `${pets} pets`);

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
  const row = (label, value) => (value ? [el('dt', {}, label), el('dd', {}, value)] : []);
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
    received() {
      return [
        text('Is the photo clear enough to paint from, and is everything here?'),
        photos.node,
        el('dl', {},
          ...row('Portrait', `${latest.size}, ${petCount(latest.pets)}`),
          ...row('Needed by', latest.needed_by ? longDate(latest.needed_by) : 'No date given'),
          ...row('Their notes', latest.notes || 'None'),
          ...row('Post to', latest.address)),
        text('If something’s missing, ask ', ...copyable(latest.email)),
        actions(main('All good, next step', () => save(finish.received(latest)))),
      ];
    },
    confirm() {
      if (!invoice) {
        return [
          text(`Make the invoice. It confirms the price and asks for the deposit.`),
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

  const top = el('div', {});
  const steps = el('div', {});
  const more = el('div', { class: 'part-actions' });
  const moreSlot = el('div', {});

  function draw() {
    const { steps: list, current, undo } = timeline(latest, invoice);
    const cancelled = latest.status === 'cancelled';
    // The photo is part of the check in step 1. After that it stays at the top, to paint from.
    const checking = current === 'received' && !cancelled;
    photos.node.classList.toggle('small', !checking);
    top.replaceChildren(...(checking ? [] : [photos.node]));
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

  // Customers are told their photos go three months after the order is finished.
  const photos = orderPhotos(order, el('div', { class: 'tidy' },
    el('p', {}, `This order finished more than ${KEEP_PHOTOS_MONTHS} months ago, so the customer's photos are due to be deleted.`),
    careful('Delete photos', 'Delete these photos for good?', () => attempt(async () => {
      await deletePhotos(order.id);
      await photos.load();
    }, "The photos weren't deleted. Check your connection and try again."))));

  const notes = el('textarea', { rows: 2, value: order.artist_notes });
  notes.addEventListener('change', () => save({ artist_notes: notes.value }));

  const node = el('li', { class: 'order-card' },
    el('h2', {}, order.pet_names),
    el('p', { class: 'hint' }, `${order.size}, ${petCount(order.pets)}, for ${order.name}`),
    top, steps, problem,
    el('details', { class: 'part' }, el('summary', {}, 'Order details'),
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
      photos.refresh(latest);
      // Only redraw when something that shows here changed, so a form being filled in is left alone.
      const { status, details_checked, deposit_paid, balance_paid, balance_asked } = latest;
      const now = JSON.stringify([status, details_checked, deposit_paid, balance_paid, balance_asked, invoice]);
      if (now === drawn) return;
      drawn = now;
      draw();
    },
  };
}
