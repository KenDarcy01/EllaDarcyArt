// What an invoice says at each stage, shared by the tracker, the PDF and the email.
import { site } from './config.js';

export const money = (amount) =>
  new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(amount);

// Dates from the database are plain days, so they are read at noon to stay on that day.
export const longDate = (day, options = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-IE', options);

const cents = (amount) => Math.round(Number(amount) * 100);

export function describe(invoice) {
  const total = (cents(invoice.price) + cents(invoice.postage)) / 100;
  const deposit = cents(invoice.deposit) / 100;
  const balance = (cents(total) - cents(deposit)) / 100;
  const depositDone = deposit === 0 || Boolean(invoice.deposit_paid_on);
  const paid = depositDone && Boolean(invoice.balance_paid_on);

  let stage = 'balance';
  if (invoice.cancelled) stage = 'cancelled';
  else if (paid) stage = 'paid';
  else if (!depositDone) stage = 'deposit';

  const dueLabel = deposit === 0 ? 'payment' : stage; // no deposit means there is only one payment
  return {
    number: `EA-${invoice.number}`,
    title: stage === 'paid' ? 'Receipt' : 'Invoice',
    fileName: `Ellas-Art-${stage === 'paid' ? 'receipt' : 'invoice'}-EA-${invoice.number}.pdf`,
    total, deposit, balance, stage, dueLabel,
    due: { deposit, balance }[stage] ?? 0,
    summary: {
      deposit: `${money(deposit)} deposit due`,
      balance: `${money(balance)} ${dueLabel} due`,
      paid: 'Paid in full',
      cancelled: 'Cancelled',
    }[stage],
  };
}

export const defaultNote = (petNames) =>
  `Thank you for your order! I can’t wait to paint ${petNames}.`.slice(0, 300);

// The words above the artist's name on the PDF. Her own note is always kept; only
// the ready-made one moves on once the deposit is paid.
export function noteFor(invoice) {
  const { stage, deposit } = describe(invoice);
  if (stage === 'cancelled') return '';
  if (stage === 'paid') return `Thank you! I hope you love your portrait of ${invoice.pet_names} as much as I loved painting it.`;
  if (stage === 'balance' && deposit > 0) {
    return invoice.note === defaultNote(invoice.pet_names)
      ? `Your portrait of ${invoice.pet_names} is finished! I’ll post it as soon as the balance is paid.` : invoice.note;
  }
  const ready = invoice.ready_on
    ? `It should be ready around ${longDate(invoice.ready_on, { day: 'numeric', month: 'long' })}.` : '';
  return [invoice.note, ready].filter(Boolean).join('\n');
}

// A first draft for the email. The artist reads it, changes it and attaches the PDF.
export function emailDraft(invoice) {
  const { number, stage, due, balance, deposit, dueLabel } = describe(invoice);
  const lines = {
    deposit: [
      `Thank you for your order! I'd love to paint ${invoice.pet_names}.`,
      ...(invoice.ready_on ? [`It should be ready around ${longDate(invoice.ready_on)}.`] : []),
      `Your invoice is attached. The ${money(deposit)} deposit books your place, and the other ${money(balance)} is due when the portrait is finished.`,
    ],
    balance: [
      ...(deposit > 0 ? [`Your portrait of ${invoice.pet_names} is finished!`] : [`Thank you for your order! I'd love to paint ${invoice.pet_names}.`]),
      `Your invoice is attached. The ${dueLabel} is ${money(due)}, and I'll post the portrait once it's paid.`,
    ],
    paid: [`Thank you! Your payment has arrived and your receipt is attached.`],
    cancelled: [`Your order has been cancelled.`],
  }[stage];
  if (due > 0 && invoice.pay_link) lines.push(`Pay by card here: ${invoice.pay_link}`);
  if (due > 0 && invoice.payment_details) lines.push(`How to pay:\n${invoice.payment_details}`);

  const subject = `${stage === 'paid' ? 'Receipt' : 'Invoice'} ${number} from ${site.name}`;
  const body = [`Hi ${invoice.customer_name},`, ...lines, `Any questions, just reply.\n${site.artist}`].join('\n\n');
  return `mailto:${encodeURIComponent(invoice.customer_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`;
}
