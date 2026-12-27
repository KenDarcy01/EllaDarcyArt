import { site, sizes, comparison, gallery } from './config.js';
import { el, euro } from './dom.js';
import { fillShared, placeholder } from './chrome.js';
import { startOrderForm } from './order-form.js';

fillShared();
showComparison();
showGallery();
showPrices();
document.querySelector('#delivery').replaceChildren(site.delivery || placeholder('Delivery cost to add'));
document.querySelector('#turnaround').replaceChildren(
  ...(site.turnaround ? [`Allow ${site.turnaround} from when the deposit is paid.`] : [placeholder('Turnaround time to add')]),
);
startOrderForm();

function showComparison() {
  const figure = document.querySelector('#compare');
  const picture = (file, alt, label, kind) =>
    file
      ? el('img', { src: `/gallery/${file}`, alt, class: kind })
      : el('div', { class: `${kind} blank` }, el('span', {}, label));
  const name = comparison.petName || 'the pet';
  const slider = el('input', {
    type: 'range', min: 0, max: 100, value: 50, 'aria-label': 'Slide between the photo and the finished portrait',
  });
  const frame = el(
    'div',
    { class: 'compare-frame' },
    picture(comparison.photo, `Photo of ${name}`, 'Photo goes here', 'photo'),
    picture(comparison.portrait, `Finished portrait of ${name}`, 'Portrait goes here', 'portrait'),
    el('div', { class: 'compare-handle' }),
    slider,
  );
  slider.addEventListener('input', () => frame.style.setProperty('--split', `${slider.value}%`));
  figure.append(frame, el('figcaption', {}, 'Slide to compare the photo and the portrait'));
}

function showGallery() {
  const list = document.querySelector('#gallery');
  if (gallery.length === 0) {
    list.append(...[1, 2, 3].map((n) => el('li', {}, el('div', { class: 'blank' }, el('span', {}, `Portrait ${n} goes here`)))));
    return;
  }
  list.append(
    ...gallery.map(({ file, alt, caption }) =>
      el('li', {}, el('img', { src: `/gallery/${file}`, alt, loading: 'lazy' }), caption ? el('p', {}, caption) : null),
    ),
  );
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
