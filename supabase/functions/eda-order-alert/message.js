// The words and look of the two emails sent when an order comes in. Kept apart
// from the function so that they can be tested.

export const ORDER_ID = /^ED-[A-Z2-9]{8}$/;

// Customers type the pet names, so keep them to one short line.
const oneLine = (text, most) => String(text ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, most);

// The customer's email goes to whatever address was typed into a public form,
// which may not be theirs. So what a visitor typed is cut down to plain words:
// no digits, dots, slashes or @, which rules out links, addresses and numbers.
const plainWords = (text, most, extra = '') =>
  String(text ?? '').replace(new RegExp(`[^\\p{L}\\p{M} '’${extra}-]+`, 'gu'), ' ').replace(/\s+/g, ' ').trim().slice(0, most).trim();

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const petCount = (pets) => (pets === 1 ? '1 pet' : `${pets} pets`);

// The look: Ella's logo on pencil yellow, graphite text on plain white. Email
// apps drop most styling, so it is tables and inline styles, and the lettering
// font falls back to an ordinary one where the app won't load it.
const SITE = 'https://elladarcy.art';
const HAND = "'Shantell Sans','Trebuchet MS',Arial,sans-serif";
const TEXT = 'Arial,Helvetica,sans-serif';
const para = (html) => `<p class="ink" style="margin:0 0 16px;color:#26262B">${html}</p>`;

function page({ title, heading, body, footer }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Shantell+Sans:wght@800&display=swap" rel="stylesheet">
<style>
@media (prefers-color-scheme: dark) {
  .page { background: #1d1d21 !important; }
  .card { background: #26262b !important; border-color: #4a4a52 !important; }
  .ink { color: #f4f4f6 !important; }
  .soft { color: #b9b9c2 !important; }
}
</style>
</head>
<body class="page" style="margin:0;padding:0;background:#ffffff">
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff">
<tr><td align="center" style="padding:20px 12px 28px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:#F7C331;border-radius:14px 14px 0 0;line-height:0"><img src="${SITE}/email-header.png" width="560" alt="Ella’s Art, pet portraits" style="display:block;width:100%;height:auto;border:0;border-radius:14px 14px 0 0"></td></tr>
<tr><td class="card" style="background:#ffffff;border:2px solid #26262B;border-top:0;border-radius:0 0 14px 14px;padding:26px 24px 22px;font-family:${TEXT};font-size:17px;line-height:1.55;color:#26262B">
<h1 class="ink" style="margin:0 0 16px;font-family:${HAND};font-weight:800;font-size:28px;line-height:1.15;color:#26262B">${heading}</h1>
${body}
</td></tr>
<tr><td class="soft" style="padding:16px 24px 0;font-family:${TEXT};font-size:13px;line-height:1.5;color:#55555e;text-align:center">${footer}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// A row of facts in a dashed yellow box.
const facts = (rows) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:2px dashed #F7C331;border-radius:10px">
${rows.map(([label, value], index) => `<tr><td class="soft" style="padding:${index ? 0 : 12}px 8px 0 16px;font-size:14px;color:#55555e;white-space:nowrap;vertical-align:top">${label}</td><td class="ink" style="padding:${index ? 0 : 12}px 16px 0 0;font-weight:bold;color:#26262B">${value}</td></tr>`).join('\n')}
<tr><td colspan="2" style="height:12px;line-height:12px;font-size:0">&nbsp;</td></tr>
</table>`;

// To Ella. Customers' names, emails and addresses are left out on purpose: they stay in the tracker.
export function alertEmail(order, { to, from, trackerUrl, customerTold }) {
  const pets = oneLine(order.pet_names, 80) || 'a pet';
  const portrait = `${oneLine(order.size, 40)}, ${petCount(order.pets)}`;
  const neededBy = order.needed_by
    ? new Date(`${order.needed_by}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    : 'no date given';
  const told = customerTold
    ? 'The customer has been sent an automatic email to say their request arrived. They are waiting to hear from you with the price and finish date.'
    : 'The customer has not been sent the automatic email yet. It goes out once all their photos have arrived. They are waiting to hear from you with the price and finish date.';
  return {
    from,
    to: [to],
    subject: `New order ${order.id}: ${pets}`,
    text: [
      'A new portrait order has come in.',
      '',
      `Order number: ${order.id}`,
      `Pet names: ${pets}`,
      `Portrait: ${portrait}`,
      `Needed by: ${neededBy}`,
      '',
      "See the photos and the customer's details in the tracker:",
      trackerUrl,
      '',
      told,
    ].join('\n'),
    html: page({
      title: `New order ${order.id}`,
      heading: 'A new order has come in',
      body: [
        facts([['Pet names', esc(pets)], ['Portrait', esc(portrait)], ['Needed by', esc(neededBy)], ['Order number', esc(order.id)]]),
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td style="background:#F7C331;border:2px solid #26262B;border-radius:10px"><a href="${esc(trackerUrl)}" style="display:inline-block;padding:12px 24px;font-family:${HAND};font-weight:800;font-size:19px;line-height:1.2;color:#26262B;text-decoration:none">Open the order tracker</a></td></tr></table>`,
        para("The photos and the customer's details are in the tracker."),
        `<p class="ink" style="margin:0;color:#26262B">${esc(told)}</p>`,
      ].join('\n'),
      footer: 'Sent by your website when an order form is filled in.',
    }),
  };
}

// To the customer: the request arrived, and Ella will write herself. The wording is fixed.
export function confirmationEmail(order, { from }) {
  const firstName = plainWords(order.name, 40).split(' ')[0] || 'there';
  const pets = plainWords(order.pet_names, 60, ',&') || 'your pet';
  const size = plainWords(order.size, 20);
  const portrait = size ? `${/^[aeiou]/i.test(size) ? 'an' : 'a'} ${size} portrait` : 'a portrait';
  const photos = order.photo_count === 1 ? 'your photo has' : `your ${order.photo_count} photos have`;
  const thanks = `Thanks for your order! I've got your request for ${portrait} of ${pets}, and ${photos} arrived safely.`;
  const next = "I'll look it over and email you personally to confirm the price and finish date. There's nothing to pay yet.";
  const mistake = "If you didn't ask for a pet portrait, someone typed your email address by mistake and you can ignore this.";
  return {
    from,
    to: [order.email],
    subject: `Your pet portrait request has arrived (${order.id})`,
    text: [
      `Hi ${firstName},`,
      '',
      thanks,
      '',
      next,
      '',
      `Your order number is ${order.id}.`,
      '',
      'Ella x',
      '',
      'Ella’s Art, hand-painted pet portraits',
      SITE,
      '',
      mistake,
    ].join('\n'),
    html: page({
      title: 'Your pet portrait request has arrived',
      heading: 'Your request has arrived',
      body: [
        para(`Hi ${esc(firstName)},`),
        para(esc(thanks)),
        para(esc(next)),
        facts([['Order number', esc(order.id)]]),
        `<p class="ink" style="margin:0;font-family:${HAND};font-weight:800;font-size:24px;line-height:1.2;color:#26262B">Ella x</p>`,
      ].join('\n'),
      footer: `Ella’s Art, hand-painted pet portraits<br><a href="${SITE}" style="color:inherit">elladarcy.art</a><br><br>${esc(mistake)}`,
    }),
  };
}
