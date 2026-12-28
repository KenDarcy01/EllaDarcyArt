// The steps an order goes through, and which one it is on. Worked out from what is
// saved on the order and its invoice, so there is no separate step to keep in line.
import { describe } from './invoice.js';

const PAINTED = ['finished', 'posted'];

// Each step has: id, title, when (the day it was done, if known), done, and undo
// (the changes that take the order back to it).
function allSteps(order, invoice) {
  const info = invoice && describe(invoice);
  const paint = {
    id: 'paint', title: 'Paint the portrait', doneTitle: 'Portrait painted',
    done: PAINTED.includes(order.status), undo: { status: 'drawing' },
  };
  const confirm = {
    title: 'Confirm the price', id: 'confirm', doneTitle: 'Price confirmed, invoice sent', when: invoice?.issued_on,
    done: Boolean(invoice) && (order.status !== 'new' || order.deposit_paid || order.balance_paid), undo: { status: 'new' },
  };
  const received = {
    id: 'received', title: 'Order received', doneTitle: 'Order received and checked', when: order.created_at,
    done: order.details_checked || order.status !== 'new' || order.deposit_paid || order.balance_paid,
    undo: { details_checked: false, status: 'new' },
  };
  const post = { id: 'post', title: 'Post it', doneTitle: 'Posted', when: order.done_at, done: order.status === 'posted', undo: { status: 'finished' } };

  if (info?.deposit === 0) { // everything is paid before painting
    return [received, confirm, {
      id: 'balance', title: 'Get the payment', doneTitle: 'Payment received', when: invoice.balance_paid_on,
      done: order.balance_paid, undo: { balance_paid: false, status: 'accepted' },
    }, paint, post];
  }
  return [received, confirm, {
    id: 'deposit', title: 'Get the deposit', doneTitle: 'Deposit received', when: invoice?.deposit_paid_on,
    done: order.deposit_paid, undo: { deposit_paid: false, status: 'accepted' },
  }, paint, {
    id: 'ask', title: 'Ask for the balance', doneTitle: 'Balance requested',
    done: order.balance_asked || order.balance_paid, undo: { balance_asked: false },
  }, {
    id: 'balance', title: 'Get the balance', doneTitle: 'Balance received', when: invoice?.balance_paid_on,
    done: order.balance_paid, undo: { balance_paid: false },
  }, post];
}

export function timeline(order, invoice) {
  const steps = allSteps(order, invoice);
  const next = steps.findIndex(({ done }) => !done);
  // A posted order is finished, whatever else was or wasn't marked along the way.
  const current = order.status === 'posted' || next === -1 ? steps.length : next;
  return {
    steps: steps.map((step, index) => ({ ...step, state: index < current ? 'done' : index === current ? 'now' : 'later' })),
    current: steps[current]?.id ?? null,
    undo: current > 0 ? steps[current - 1].undo : null,
  };
}

// What to save when a step is finished. The status only ever moves forward here.
const ORDER = ['new', 'accepted', 'drawing', 'finished', 'posted'];
const atLeast = (order, status) => (ORDER.indexOf(order.status) < ORDER.indexOf(status) ? { status } : {});

export const finish = {
  received: () => ({ details_checked: true }),
  confirm: (order) => atLeast(order, 'accepted'),
  deposit: (order) => ({ deposit_paid: true, ...atLeast(order, 'drawing') }),
  paint: (order) => atLeast(order, 'finished'),
  ask: () => ({ balance_asked: true }),
  balance: (order) => ({ balance_paid: true, ...atLeast(order, 'drawing') }),
  post: () => ({ status: 'posted' }),
};

// Where a cancelled order goes when it is opened again.
export function reopened(order, invoice) {
  if (order.balance_asked) return { status: 'finished' };
  if (order.deposit_paid || order.balance_paid) return { status: 'drawing' };
  return { status: invoice ? 'accepted' : 'new' };
}
