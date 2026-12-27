// Bits shared by the public pages: artist name, Instagram links, preview banner.
import { site } from './config.js';
import { el } from './dom.js';

export function fillShared() {
  for (const node of document.querySelectorAll('[data-brand]')) node.textContent = site.name;
  for (const node of document.querySelectorAll('[data-artist]')) node.textContent = site.artist;

  for (const node of document.querySelectorAll('[data-email]')) {
    if (site.email) {
      node.href = `mailto:${site.email}`;
      node.textContent = site.email;
    } else {
      node.closest('p').remove();
    }
  }
  for (const node of document.querySelectorAll('[data-instagram]')) {
    if (site.instagram) {
      node.href = `https://www.instagram.com/${encodeURIComponent(site.instagram)}/`;
      node.textContent = `@${site.instagram}`;
    } else {
      node.replaceWith(placeholder('Instagram handle to add'));
    }
  }

  if (site.preview) {
    document.head.append(el('meta', { name: 'robots', content: 'noindex' }));
    document.body.prepend(
      el('p', { class: 'preview-banner' }, 'Preview. Anything in a dashed box is still to be filled in.'),
    );
  }
}

export const placeholder = (text) => el('span', { class: 'todo' }, text);
