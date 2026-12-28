// Fetches the fonts and logo, once, and makes the PDF file.
import regular from './fonts/dm-sans-400.ttf?url';
import bold from './fonts/dm-sans-700.ttf?url';
import hand from './fonts/shantell-sans-800.ttf?url';
import logo from './invoice-logo.png?url';
import { describe } from './invoice.js';
import { drawInvoice } from './invoice-pdf.js';

let files;

async function load() {
  const entries = await Promise.all(Object.entries({ regular, bold, hand, logo }).map(async ([name, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${url}`);
    return [name, await response.arrayBuffer()];
  }));
  return Object.fromEntries(entries);
}

export function prepare() {
  files ??= load().catch((error) => { files = undefined; throw error; });
  return files;
}

export async function makeInvoiceFile(invoice) {
  return new File([await drawInvoice(invoice, await prepare())], describe(invoice).fileName, { type: 'application/pdf' });
}
