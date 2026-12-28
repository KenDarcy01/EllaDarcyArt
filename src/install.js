// The banner that helps the artist add the orders page to her phone's home screen.
// Phones don't offer one way to do this, so the steps depend on the phone and browser.
import { el } from './dom.js';

const CLOSED = 'orders-app-banner'; // when it was closed, or 'installed'
const QUIET_DAYS = 30;

// Which steps fit. null means there is nothing to show, as on a computer.
export function phoneKind({ userAgent: ua, maxTouchPoints = 0 }) {
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1); // an iPad says it's a Mac
  const android = /Android/.test(ua);
  if (!apple && !android) return null;
  // Links opened inside another app, such as Instagram, can't be added from there.
  const insideApp = /FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|GSA\/|LinkedInApp|; wv\)/.test(ua) || (apple && !/Safari\//.test(ua));
  if (insideApp) return apple ? 'apple-inside-app' : 'android-inside-app';
  if (apple) return /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo/.test(ua) ? 'apple-other' : 'apple-safari';
  if (/SamsungBrowser/.test(ua)) return 'android-samsung';
  return /Firefox/.test(ua) ? 'android-other' : 'android-chrome';
}

const b = (text) => el('strong', {}, text);
const STEPS = {
  'apple-safari': () => [
    ['Tap ', b('⋯'), ' next to the address, then ', b('Share'), '. If you can see the share symbol (a square with an arrow), tap that instead.'],
    ['Scroll down and tap ', b('Add to Home Screen'), '.'],
    ['Keep ', b('Open as Web App'), ' on if you see it, and tap ', b('Add'), '.'],
  ],
  'apple-other': () => [
    ['Tap the share symbol (a square with an arrow) by the address or in the menu.'],
    ['Scroll down and tap ', b('Add to Home Screen'), '.'],
    ['Tap ', b('Add'), '.'],
  ],
  'android-chrome': () => [
    ['Tap ', b('⋮'), ' next to the address.'],
    ['Tap ', b('Install and create shortcut'), ' or ', b('Add to Home screen'), '.'],
    ['Tap ', b('Install'), '.'],
  ],
  'android-samsung': () => [
    ['Tap ', b('☰'), ' at the bottom.'],
    ['Tap ', b('Add page to'), ' or ', b('Add to'), ', then ', b('Home screen'), '.'],
    ['Tap ', b('Add'), ' or ', b('Install'), '.'],
  ],
  'android-other': () => [
    ['Open the browser’s menu.'],
    ['Tap ', b('Add to Home screen'), ' or ', b('Install'), '.'],
  ],
  'apple-inside-app': () => insideApp('Safari'),
  'android-inside-app': () => insideApp('Chrome'),
};
const insideApp = (browser) => [
  ['This page is open inside another app. Open its menu and choose ', b('Open in browser'), ` or ${browser}.`],
  ['If you can’t find that, open ', b(browser), ' and type ', b(`${location.host}/orders/`)],
  ['The steps to add it will show there.'],
];

const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
// Storage can be switched off in a private window. The banner then just shows again next time.
const remember = (value) => { try { localStorage.setItem(CLOSED, value); } catch { /* shown again next time */ } };
const recall = () => { try { return localStorage.getItem(CLOSED); } catch { return null; } };

export function offerInstall() {
  // Android shares this memory between the browser and the app, so the browser stops asking too.
  if (installed()) return remember('installed');
  const kind = phoneKind(navigator);
  const closed = recall();
  if (!kind || closed === 'installed' || Date.now() - Number(closed ?? 0) < QUIET_DAYS * 86_400_000) return;

  const steps = el('ol', { hidden: true }, ...STEPS[kind]().map((step) => el('li', {}, ...step)));
  const show = el('button', { class: 'button', type: 'button', 'aria-expanded': 'false' }, 'Show me how');
  const close = el('button', { class: 'quiet', type: 'button' }, 'Not now');
  const banner = el('aside', { class: 'install', 'aria-label': 'Add to home screen' },
    el('img', { src: '/apple-touch-icon.png', alt: '', width: 48, height: 48 }),
    el('p', {}, b('Open your orders in one tap'), ' Add this page to your home screen.'),
    steps, el('div', { class: 'step-actions' }, show, close));

  let prompt = null; // Android's own install question, when the browser offers it
  const hide = (value) => {
    remember(value);
    banner.remove();
    document.body.classList.remove('has-install');
  };
  show.addEventListener('click', async () => {
    if (prompt) {
      const asking = prompt;
      prompt = null; // it can only be used once
      show.textContent = 'Show me how';
      asking.prompt();
      if ((await asking.userChoice).outcome === 'accepted') hide('installed');
      return;
    }
    steps.hidden = false;
    show.hidden = true;
    close.textContent = 'Close';
  });
  close.addEventListener('click', () => hide(String(Date.now())));
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    if (!steps.hidden) return; // she is already following the steps
    prompt = event;
    show.textContent = 'Add it';
  });
  addEventListener('appinstalled', () => hide('installed'));

  document.body.append(banner);
  document.body.classList.add('has-install');
}
