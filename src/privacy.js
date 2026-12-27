import { site } from './config.js';
import { el } from './dom.js';
import { fillShared, placeholder } from './chrome.js';

fillShared();
document.querySelector('#contact-email').replaceChildren(
  site.email ? el('a', { href: `mailto:${site.email}` }, site.email) : placeholder('contact email to add'),
);
document.querySelector('#retention').replaceChildren(
  site.photoRetention || placeholder('how long orders and photos are kept, to agree'),
);
