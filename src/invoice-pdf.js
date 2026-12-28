// Draws an invoice as an A4 PDF in the Sketchbook look. Loaded only when a PDF is
// made. Everything is measured in px on a 794 x 1123 page, from the top left.
import {
  PDFDocument, PDFName, PDFString, LineCapStyle, rgb,
  concatTransformationMatrix, popGraphicsState, pushGraphicsState,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { site, sizes } from './config.js';
import { describe, longDate, money, noteFor } from './invoice.js';

const W = 794;
const H = 1123;
const PT = 0.75; // px to points
const LEFT = 64;
const RIGHT = W - 64;
const FOOTER = 1040;

const GRAPHITE = rgb(0.149, 0.149, 0.169);
const MUTED = rgb(0.333, 0.333, 0.369);
const PENCIL = rgb(0.969, 0.765, 0.192);
const ERASER = rgb(0.957, 0.624, 0.69);
const DOT = rgb(0.86, 0.86, 0.865);
const WHITE = rgb(1, 1, 1);

// files: { regular, bold, hand, logo }, each the bytes of a font or a PNG.
export async function drawInvoice(invoice, files) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, bold, hand] = await Promise.all(
    [files.regular, files.bold, files.hand].map((bytes) => doc.embedFont(bytes, { subset: true })));
  const logo = await doc.embedPng(files.logo);
  const page = doc.addPage([W * PT, H * PT]);
  const info = describe(invoice);

  doc.setTitle(`${info.title} ${info.number}`, { showInWindowTitleBar: true });
  doc.setAuthor(site.name);
  doc.setLanguage('en-IE');

  // Letters the font can't draw are replaced by their plain form, and emoji are dropped.
  const known = new Map([regular, bold, hand].map((font) => [font, new Set(font.getCharacterSet())]));
  const clean = (text, font) => Array.from(String(text).normalize('NFC'), (char) => {
    if (char === '\n' || known.get(font).has(char.codePointAt(0))) return char;
    if (/\s/.test(char)) return ' ';
    return Array.from(char.normalize('NFD')).filter((part) => known.get(font).has(part.codePointAt(0))).join('');
  }).join('');

  const width = (text, font, size) => font.widthOfTextAtSize(clean(text, font), size);
  function write(text, x, baseline, { font = regular, size = 16, color = GRAPHITE, right = false } = {}) {
    const shown = clean(text, font);
    page.drawText(shown, {
      x: (right ? x - font.widthOfTextAtSize(shown, size) : x) * PT, y: (H - baseline) * PT, size: size * PT, font, color,
    });
  }
  function wrap(text, font, size, max) {
    const lines = [];
    for (const paragraph of clean(text, font).split('\n')) {
      let line = '';
      for (let word of paragraph.split(' ').filter(Boolean)) {
        if (line && width(`${line} ${word}`, font, size) <= max) { line += ` ${word}`; continue; }
        if (line) lines.push(line);
        while (width(word, font, size) > max) { // a word longer than the line
          let cut = word.length - 1;
          while (cut > 1 && width(word.slice(0, cut), font, size) > max) cut -= 1;
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        line = word;
      }
      if (line) lines.push(line);
    }
    return lines;
  }
  // Text in a box: smaller type is used when it would run past the most lines allowed.
  function fit(text, font, max, steps) {
    for (const [size, most] of steps) {
      const lines = wrap(text, font, size, max);
      if (lines.length <= most) return { lines, size };
    }
    const [size, most] = steps.at(-1);
    const lines = wrap(text, font, size, max).slice(0, most);
    lines[most - 1] += '…';
    return { lines, size };
  }

  const path = (d, x, y, options) => page.drawSvgPath(d, { x: x * PT, y: (H - y) * PT, scale: PT, ...options });
  const line = (x1, x2, y, thickness, dashArray) => page.drawLine({
    start: { x: x1 * PT, y: (H - y) * PT }, end: { x: x2 * PT, y: (H - y) * PT },
    thickness: thickness * PT, color: GRAPHITE, opacity: dashArray ? 0.5 : 1, dashArray: dashArray?.map((n) => n * PT),
  });
  const box = (x, y, w, h, color, [a, b, c, d]) => path(
    `M${a} 0H${w - b}Q${w} 0 ${w} ${b}V${h - c}Q${w} ${h} ${w - c} ${h}H${d}Q0 ${h} 0 ${h - d}V${a}Q0 0 ${a} 0Z`,
    x, y, { color, borderColor: GRAPHITE, borderWidth: 2.5 });
  function tilted(degrees, x, y, draw) {
    const angle = (degrees * Math.PI) / 180;
    const [cos, sin, px, py] = [Math.cos(angle), Math.sin(angle), x * PT, (H - y) * PT];
    page.pushOperators(pushGraphicsState(),
      concatTransformationMatrix(cos, sin, -sin, cos, px - px * cos + py * sin, py - px * sin - py * cos));
    draw();
    page.pushOperators(popGraphicsState());
  }

  // Dotted paper: each row is one dashed line whose dashes are round dots.
  for (let y = 11; y < H; y += 22) {
    page.drawLine({
      start: { x: 11 * PT, y: (H - y) * PT }, end: { x: W * PT, y: (H - y) * PT },
      thickness: 2.4 * PT, color: DOT, lineCap: LineCapStyle.Round, dashArray: [0, 22 * PT],
    });
  }

  // Heading and logo
  write(info.title, LEFT, 150, { font: hand, size: 60 });
  path(`M0 7${'q11-9 22 0t22 0'.repeat(5)}`, LEFT, 170, { borderColor: PENCIL, borderWidth: 5 });
  page.drawImage(logo, { x: (RIGHT - 170) * PT, y: (H - 216) * PT, width: 170 * PT, height: 160.6 * PT });

  // For, from, details
  const column = (RIGHT - LEFT - 48) / 3;
  let y = 262;
  const columns = [
    ['For', `${invoice.customer_name}\n${invoice.customer_address}`],
    ['From', `${site.name}\n${invoice.seller_name}\n${invoice.seller_address}`],
    ['Details', `${info.title === 'Receipt' ? 'For invoice' : 'Invoice'} ${info.number}\nOrder ${invoice.order_id}\n${longDate(invoice.issued_on)}`],
  ];
  let bottom = y;
  columns.forEach(([label, text], index) => {
    const x = LEFT + index * (column + 24);
    write(label, x, y, { font: bold, size: 14 });
    const { lines, size } = fit(text, regular, column, [[16, 6], [13, 9], [10, 11]]);
    lines.forEach((words, row) => write(words, x, y + 25 + row * size * 1.5, { size }));
    bottom = Math.max(bottom, y + 25 + (lines.length - 1) * size * 1.5);
  });

  // The table
  const top = bottom + 34;
  const inside = [LEFT + 24, RIGHT - 24];
  const size = sizes.find(({ name }) => name === invoice.size);
  const item = fit(`Hand-painted pet portrait of ${invoice.pet_names}`, bold, 500, [[16, 2], [13, 3]]);
  const itemLines = item.lines.length;
  const paidOn = (day, otherwise) => (day ? `, paid ${longDate(day)}` : ` ${otherwise}`);
  const sums = [['Total', info.total, bold]];
  if (info.deposit > 0) {
    sums.push([`Deposit${paidOn(invoice.deposit_paid_on, 'to book')}`, info.deposit, regular]);
    sums.push([`Balance${paidOn(invoice.balance_paid_on, 'before posting')}`, info.balance, regular]);
  } else if (invoice.balance_paid_on) {
    sums.push([`Paid ${longDate(invoice.balance_paid_on)}`, info.total, regular]);
  }
  const postage = Number(invoice.postage);
  const itemBottom = top + 82 + (itemLines - 1) * item.size * 1.35 + 40;
  const postageBottom = itemBottom + (postage > 0 ? 47 : 0);
  const tableBottom = postageBottom + 16 + sums.length * 33;
  box(LEFT, top, RIGHT - LEFT, tableBottom - top, WHITE, [8, 14, 6, 16]);
  write('Description', inside[0], top + 36, { font: bold, size: 14 });
  write('Amount', inside[1], top + 36, { font: bold, size: 14, right: true });
  line(...inside, top + 53, 2.5);
  item.lines.forEach((words, row) => write(words, inside[0], top + 82 + row * item.size * 1.35, { font: bold, size: item.size }));
  write(money(invoice.price), inside[1], top + 82, { right: true });
  write([invoice.size + (size ? ` (${size.dimensions})` : ''), invoice.pets === 1 ? 'one pet' : `${invoice.pets} pets`].join(', '),
    inside[0], itemBottom - 18, { size: 14, color: MUTED });
  line(...inside, itemBottom, 2, [7, 5]);
  if (postage > 0) {
    write('Postage', inside[0], itemBottom + 29);
    write(money(postage), inside[1], itemBottom + 29, { right: true });
    line(...inside, postageBottom, 2, [7, 5]);
  }
  sums.forEach(([label, amount, font], row) => {
    write(label, inside[0], postageBottom + 31 + row * 33, { font });
    write(money(amount), inside[1], postageBottom + 31 + row * 33, { font, right: true });
  });

  // What to do now, on a taped-down slip
  const slip = tableBottom + 40;
  const open = info.due > 0;
  const how = open && invoice.payment_details
    ? fit(invoice.payment_details, regular, RIGHT - LEFT - 56, [[15, 4], [12, 6]]) : { lines: [], size: 15 };
  const slipHeight = 118 + (how.lines.length ? 14 + how.lines.length * how.size * 1.45 : 0);
  let button = null;
  tilted(0.7, W / 2, slip + slipHeight / 2, () => {
    box(LEFT, slip, RIGHT - LEFT, slipHeight, WHITE, [6, 10, 5, 12]);
    tilted(2.3, W / 2, slip, () => page.drawRectangle({
      x: (W / 2 - 45) * PT, y: (H - slip - 13) * PT, width: 90 * PT, height: 26 * PT, color: info.stage === 'paid' ? ERASER : PENCIL,
    }));
    const x = LEFT + 28;
    if (open) {
      const name = info.dueLabel;
      write(`${name[0].toUpperCase()}${name.slice(1)} due now`, x, slip + 44, { font: bold });
      write(money(info.due), x, slip + 91, { font: hand, size: 44 });
      if (invoice.pay_link) {
        const label = info.dueLabel === 'payment' ? 'Pay by card' : `Pay the ${info.dueLabel}`;
        const w = width(label, hand, 20) + 57;
        const [bx, by, bh] = [RIGHT - 28 - w, slip + 33, 53];
        const shape = `M20 1Q${w / 2}-1 ${w - 3} 2Q${w + 1} ${bh / 2} ${w - 2} ${bh - 2}Q${w / 2} ${bh + 2} 4 ${bh}Q-1 ${bh / 2} 3 6Q6 1 20 1Z`;
        path(shape, bx + 4, by + 4, { color: GRAPHITE, borderColor: GRAPHITE, borderWidth: 2.5 });
        path(shape, bx, by, { color: PENCIL, borderColor: GRAPHITE, borderWidth: 2.5 });
        write(label, bx + 28, by + 34, { font: hand, size: 20 });
        button = [bx, by, w, bh];
      }
      how.lines.forEach((words, row) => write(words, x, slip + 122 + row * how.size * 1.45, { size: how.size }));
    } else {
      write(info.stage === 'paid' ? 'Paid in full' : 'Cancelled', x, slip + 58, { font: hand, size: 40 });
      write(info.stage === 'paid' ? `${money(info.total)} received. Nothing more to pay.` : 'There is nothing to pay on this invoice.', x, slip + 90);
    }
  });
  const link = (x, yTop, w, h, uri) => page.node.addAnnot(doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
    Rect: [x * PT, (H - yTop - h) * PT, (x + w) * PT, (H - yTop) * PT],
    A: { Type: 'Action', S: PDFName.of('URI'), URI: PDFString.of(new URL(uri).href.replace(/[()\\]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)) },
  })));
  if (button) link(...button, invoice.pay_link);

  // The note, in as much room as is left above the footer
  const words = noteFor(invoice);
  const noteTop = slip + slipHeight + 50;
  const footer = Math.max(FOOTER, slip + slipHeight + 14); // only a very full page pushes it down
  const room = footer - 24 - noteTop;
  const steps = [21, 17, 14, 11].map((px) => [px, Math.floor(room / (px * 1.4))]).filter(([, most]) => most >= 1);
  if (words.trim() && steps.length) {
    const note = fit(`${words}\n${site.artist}`, hand, 640, steps);
    note.lines.forEach((text, row) => write(text, LEFT, noteTop + row * note.size * 1.4, { font: hand, size: note.size }));
  }

  // Footer
  line(LEFT, RIGHT, footer, 2, [7, 5]);
  const contacts = [[site.email, `mailto:${site.email}`], [`@${site.instagram}`, `https://www.instagram.com/${site.instagram}/`], [site.website, `https://${site.website}`]]
    .filter(([text]) => text && text !== '@');
  contacts.forEach(([text, uri], index) => {
    const w = width(text, regular, 15);
    const x = LEFT + (index * (RIGHT - LEFT - w)) / Math.max(1, contacts.length - 1);
    write(text, x, footer + 32, { size: 15 });
    link(x, footer + 14, w, 26, uri);
  });

  return doc.save();
}
