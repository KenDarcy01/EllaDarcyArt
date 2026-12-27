import { site, sizes, comparison, gallery } from './config.js';
import { el, euro } from './dom.js';
import { fillShared, placeholder } from './chrome.js';
import { startOrderForm } from './order-form.js';

fillShared();
showComparison();
showGallery();
showPrices();
document.querySelector('#sample-note').hidden = !site.samplePrices;
document.querySelector('#delivery').replaceChildren(site.delivery || placeholder('Delivery cost to add'));
document.querySelector('#turnaround').replaceChildren(
  ...(site.turnaround ? [`It takes ${site.turnaround} from when the deposit is paid. You'll get the exact date with your order confirmation.`] : [placeholder('Turnaround time to add')]),
);
startOrderForm();

// A picture stuck to the page with a strip of tape.
function taped(tag, file, alt, label, caption) {
  return el(tag, { class: 'taped' },
    el('div', { class: 'frame' },
      file ? el('img', { src: `/gallery/${file}`, alt, loading: 'lazy' }) : el('div', { class: 'blank' }, el('span', {}, label))),
    caption ? el('p', { class: 'caption' }, caption) : null);
}

function showComparison() {
  const name = comparison.petName || 'the pet';
  document.querySelector('#compare').prepend(
    taped('div', comparison.photo, `Photo of ${name}`, 'Photo goes here', 'your photo'),
    taped('div', comparison.portrait, `Finished portrait of ${name}`, 'Portrait goes here', 'the portrait'),
  );
}

function showGallery() {
  const list = document.querySelector('#gallery');
  const items = gallery.length
    ? gallery.map(({ file, alt, caption }) => taped('li', file, alt, '', caption))
    : [1, 2, 3, 4].map((n) => taped('li', '', '', `Portrait ${n} goes here`, ''));
  list.append(...items);
}

function showPrices() {
  const petCounts = Object.keys(sizes[0].prices);
  document.querySelector('#price-table').append(
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Size'),
      ...petCounts.map((n) => el('th', { scope: 'col' }, n === '1' ? '1 pet' : `${n} pets`)))),
    el('tbody', {}, ...sizes.map((size) =>
      el('tr', {},
        el('th', { scope: 'row' }, size.name, el('small', {}, size.dimensions)),
        ...petCounts.map((n) => el('td', {}, size.prices[n] === null ? placeholder('€ ?') : euro(size.prices[n]))),
      ))),
  );
}
