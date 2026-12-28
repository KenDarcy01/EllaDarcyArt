import { site, sizes, depositShare } from './config.js';
import { el, euro } from './dom.js';
import { placeholder } from './chrome.js';
import { decode, preparePhoto, MAX_PHOTOS } from './photos.js';

const $ = (selector) => document.querySelector(selector);
let photos = [];
let pending = null; // the order being sent, kept so a retry finishes it instead of sending a second one

export function startOrderForm() {
  if (!site.ordersOpen) {
    $('#order-area').replaceChildren(
      el('p', { class: 'lede' }, 'Orders are closed for now. New places are announced on Instagram.'),
    );
    return;
  }

  $('#size-choices').append(
    ...sizes.map((size, index) =>
      el('label', { class: 'choice' },
        el('input', { type: 'radio', name: 'size', value: size.id, checked: index === 0 }),
        el('span', {}, el('strong', {}, size.name), el('small', {}, size.dimensions))),
    ),
  );
  $('#pets').append(...Object.keys(sizes[0].prices).map((n) => el('option', { value: n }, n)));
  $('#neededBy').min = localDate();

  $('#size-choices').addEventListener('change', showTotal);
  $('#pets').addEventListener('change', showTotal);
  $('#photos').addEventListener('change', addPhotos);
  $('#order-form').addEventListener('submit', submit);
  showTotal();
}

function localDate() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function selection() {
  const form = new FormData($('#order-form'));
  const size = sizes.find(({ id }) => id === form.get('size'));
  const pets = Number(form.get('pets'));
  return { form, size, pets, price: size.prices[pets], depositLink: size.depositLinks[pets] };
}

const depositFor = (price) => Math.round(price * depositShare * 100) / 100;

function showTotal() {
  const { price } = selection();
  $('#total').replaceChildren(
    ...(price === null
      ? [placeholder('Total and deposit show here once prices are added')]
      : [el('strong', {}, euro(price)), ' plus delivery. Half is paid as a deposit to book.',
        ...(site.samplePrices ? [' ', placeholder('Sample price')] : [])]),
  );
}

async function addPhotos(event) {
  const chosen = [...event.target.files];
  event.target.value = ''; // so the same file can be picked again after removing it
  const unreadable = [];
  let tooMany = false;
  for (const file of chosen) {
    if (photos.length >= MAX_PHOTOS) { tooMany = true; break; }
    try {
      await decode(file);
      if (photos.length < MAX_PHOTOS) photos.push({ file, url: URL.createObjectURL(file) });
    } catch {
      unreadable.push(file.name);
    }
  }
  showPhotos();
  if (unreadable.length) showError(`Couldn't open ${unreadable.join(', ')}. Try a JPEG or PNG photo.`, $('#photos'));
  else if (tooMany) showError(`Only the first ${MAX_PHOTOS} photos were added.`, $('#photos'));
  else clearError();
}

function showPhotos() {
  $('#thumbs').replaceChildren(
    ...photos.map((photo) => {
      const remove = el('button', { type: 'button', 'aria-label': `Remove ${photo.file.name}` }, '×');
      remove.addEventListener('click', () => {
        URL.revokeObjectURL(photo.url);
        photos = photos.filter((other) => other !== photo);
        showPhotos();
        $('#photos').focus();
      });
      return el('li', {}, el('img', { src: photo.url, alt: photo.file.name }), remove);
    }),
  );
}

// The message sits beside the field it's about, since the button can be a long scroll away.
function showError(message, field) {
  const box = $('#form-error');
  if (field) field.closest('.field').append(box);
  else $('#submit').before(box);
  box.textContent = message;
  box.hidden = false;
  document.querySelectorAll('[aria-invalid]').forEach((node) => node.removeAttribute('aria-invalid'));
  field?.setAttribute('aria-invalid', 'true');
  field?.focus();
}

function clearError() {
  $('#form-error').hidden = true;
  document.querySelectorAll('[aria-invalid]').forEach((node) => node.removeAttribute('aria-invalid'));
}

function findProblem() {
  const required = [
    ['#petNames', "Add your pet's name."],
    ['#name', 'Add your name.'],
    ['#email', 'Add your email address.'],
    ['#address', 'Add the delivery address.'],
  ];
  if (!$('#petNames').value.trim()) return required[0];
  if (photos.length === 0) return ['#photos', 'Add at least one photo of your pet.'];
  const missing = required.find(([selector]) => !$(selector).value.trim());
  if (missing) return missing;
  if (!$('#email').validity.valid) return ['#email', 'Check the email address. It should look like name@example.com.'];
  if (!$('#neededBy').validity.valid) return ['#neededBy', 'Choose a date from today onwards.'];
  return null;
}

async function submit(event) {
  event.preventDefault();
  if (!pending?.saved) {
    const problem = findProblem();
    if (problem) return showError(problem[1], $(problem[0]));
  }
  clearError();

  const button = $('#submit');
  button.disabled = true;
  button.textContent = 'Sending your photos…';
  try {
    const { newReference, saveOrder, sendPhotos, announceOrder } = await import('./send-order.js');
    if (!pending?.saved) {
      const choice = selection();
      const images = [];
      for (const { file } of photos) images.push(await preparePhoto(file));
      pending = { reference: pending?.reference ?? newReference(), order: readOrder(choice), choice, images, saved: false };
      await saveOrder(pending.reference, pending.order, images.length);
      pending.saved = true;
    }
    await sendPhotos(pending.reference, pending.images);
    announceOrder(pending.reference);
    showThanks(pending.reference, pending.order, pending.choice);
  } catch (error) {
    console.error(error);
    button.disabled = false;
    if (pending?.saved) {
      // The order is in, so tell Ella even if the customer gives up on the photos.
      import('./send-order.js').then(({ announceOrder }) => announceOrder(pending.reference), console.error);
      // Its details can no longer be edited here.
      document.querySelectorAll('#order-form fieldset').forEach((group) => { group.disabled = true; });
      button.textContent = 'Send photos again';
      showError(`Your order ${pending.reference} was saved, but some photos didn't arrive. Check your connection and send them again.`);
    } else {
      button.textContent = 'Send order';
      showError("Your order didn't send. Everything you typed is still here, so check your connection and try again.");
    }
  }
}

function readOrder({ form, size, pets, price }) {
  const text = (key) => form.get(key).trim();
  return {
    name: text('name'),
    email: text('email'),
    contact: text('contact'),
    address: text('address'),
    size: size.name,
    pets,
    pet_names: text('petNames'),
    price,
    needed_by: text('neededBy') || null,
    notes: text('notes'),
    may_share: form.has('mayShare'),
  };
}

function showThanks(reference, order, { price, depositLink }) {
  const parts = [
    el('h3', { tabIndex: -1 }, 'Order sent. Thank you!'),
    el('p', {}, 'Your order number is ', el('strong', { class: 'reference' }, reference), '. Take a screenshot or write it down.'),
  ];
  if (depositLink && price !== null) {
    const url = new URL(depositLink);
    url.searchParams.set('client_reference_id', reference);
    url.searchParams.set('prefilled_email', order.email);
    parts.push(
      el('p', {}, `Pay the ${euro(depositFor(price))} deposit to book your place.`),
      el('p', {}, el('a', { class: 'button', href: url.href }, `Pay ${euro(depositFor(price))} deposit`)),
    );
  } else {
    parts.push(el('p', {}, `An email is on its way to ${order.email} to say your request arrived. If you can't see it, check your spam folder. ${site.artist} will then email you herself to confirm the price and finish date, with an invoice for the deposit.`));
  }
  if (site.instagram) {
    parts.push(el('p', {}, 'Any questions? ',
      el('a', { href: `https://ig.me/m/${encodeURIComponent(site.instagram)}` }, 'Send a message on Instagram'),
      ' with your order number.'));
  }
  $('#order-area').replaceChildren(el('div', { class: 'thanks' }, ...parts));
  $('#order-area h3').focus();
}
