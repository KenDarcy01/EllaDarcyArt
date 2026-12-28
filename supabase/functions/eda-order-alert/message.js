// The words of the new-order email. Kept apart from the function so that it can be tested.

export const ORDER_ID = /^ED-[A-Z2-9]{8}$/;

// Customers type the pet names, so keep them to one short line.
const oneLine = (text, most) => String(text ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, most);

// Customers' names, emails and addresses are left out on purpose: they stay in the tracker.
export function alertEmail(order, { to, from, trackerUrl }) {
  const pets = oneLine(order.pet_names, 80) || 'a pet';
  const neededBy = order.needed_by
    ? new Date(`${order.needed_by}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    : 'no date given';
  return {
    from,
    to: [to],
    subject: `New order ${order.id}: ${pets}`,
    text: [
      'A new portrait order has come in.',
      '',
      `Order number: ${order.id}`,
      `Pet names: ${pets}`,
      `Portrait: ${oneLine(order.size, 40)}, ${order.pets === 1 ? '1 pet' : `${order.pets} pets`}`,
      `Needed by: ${neededBy}`,
      '',
      "See the photos and the customer's details in the tracker:",
      trackerUrl,
      '',
      'The customer has not been sent an email. They are waiting to hear from you.',
    ].join('\n'),
  };
}
