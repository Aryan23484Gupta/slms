import fs from 'node:fs';
import path from 'node:path';
import { jsPDF } from 'jspdf';
import { config } from '../config/env.js';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { formatDate, formatDateTime } from '../utils/dates.js';
import { readImage } from './storage.js';

/*
 * Payment receipt (A5). Warm red-to-orange header, "received from" block with the amount card, amount in
 * words, a description table, payment mode with a PAID stamp, and a term-fee / settled / balance strip.
 * Poppins is embedded so the rupee sign (₹) renders; the built-in PDF fonts cannot draw it.
 */

const FONT_DIR = path.join(config.root, 'assets', 'fonts');
const FONTS = [
  ['Poppins-Regular.ttf', 'normal'],
  ['Poppins-Medium.ttf', 'medium'],
  ['Poppins-SemiBold.ttf', 'semibold'],
  ['Poppins-Bold.ttf', 'bold'],
];
const FAMILY = 'Poppins';
let fontCache = null;

function loadFonts() {
  if (fontCache) return fontCache;
  fontCache = [];
  for (const [file, style] of FONTS) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) fontCache.push({ file, style, data: fs.readFileSync(full).toString('base64') });
  }
  return fontCache;
}

const C = {
  headerFrom: [142, 31, 43],
  headerTo: [227, 148, 55],
  tableFrom: [122, 58, 30],
  tableTo: [217, 138, 43],
  brown: [122, 58, 30],
  amount: [138, 74, 34],
  ink: [31, 31, 31],
  muted: [125, 125, 125],
  faint: [160, 160, 160],
  line: [236, 226, 214],
  cream: [253, 246, 236],
  creamBorder: [238, 222, 200],
  accent: [217, 138, 43],
  ring: [242, 190, 40],
  green: [30, 142, 78],
  greenBg: [232, 245, 238],
  stamp: [46, 158, 91],
  red: [200, 45, 45],
};

const PAGE_MARGIN = 25;

// ------------------------------------------------------------------ text helpers

/** "₹1,500" or "₹1,500.50" (Indian digit grouping). */
export function inr(n) {
  const value = Math.round(Number(n || 0) * 100) / 100;
  const decimals = Number.isInteger(value) ? 0 : 2;
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n) {
  if (n < 20) return ONES[n];
  return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(' ');
}

function belowThousand(n) {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/** Whole number in words using the Indian system (thousand, lakh, crore). */
export function numberToIndianWords(num) {
  let n = Math.floor(Math.abs(Number(num) || 0));
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return parts.join(' ');
}

/** "Rupees Three Hundred Fifty Only" / "Rupees Ten and Fifty Paise Only". */
export function amountInWords(amount) {
  const value = Math.round(Math.abs(Number(amount) || 0) * 100);
  const rupeesPart = Math.floor(value / 100);
  const paise = value % 100;
  const words = `Rupees ${numberToIndianWords(rupeesPart)}`;
  return `${paise ? `${words} and ${belowHundred(paise)} Paise` : words} Only`;
}

function time12(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (!Number.isFinite(h)) return '';
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

const shiftTime = (s) => (s?.startTime && s?.endTime ? `${time12(s.startTime)} – ${time12(s.endTime)}` : '');
const upperMeridiem = (text) => text.replace(/\b(am|pm)\b/gi, (x) => x.toUpperCase());

const PURPOSE_TITLES = {
  membership: 'Library membership fee',
  renewal: 'Membership renewal fee',
  upgrade: 'Plan upgrade fee',
  downgrade: 'Plan change fee',
  locker: 'Locker fee',
};

const METHOD_LABELS = { cash: 'Cash', upi: 'UPI', online: 'Online' };

function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w[0] || ''));
  if (!words.length) return 'L';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
}

/** Builds the plain content of the receipt (exported for tests). */
export function receiptContent({ library, student, payment, membership, memberCode, seatNumber, settledAmount, termFee, locationText }) {
  const tz = library.timezone;
  const refunded = Number(payment.refundedAmount || 0);
  const net = Math.max(0, Number(payment.amount || 0) - refunded);

  const shifts = membership?.shifts || [];
  const seat = shifts.map((s) => s.seatNumber).filter(Boolean).join(', ') || seatNumber || null;
  const planName = membership?.planSnapshot?.name || null;
  const detailLine = [
    planName,
    seat ? `Seat ${seat}` : null,
    shifts.length ? shifts.map((s) => s.name).filter(Boolean).join(' + ') : null,
    shifts.length ? shifts.map(shiftTime).filter(Boolean).join(', ') : null,
  ].filter(Boolean);

  const purposeTitle = PURPOSE_TITLES[payment.purpose];
  const title = purposeTitle || payment.description || 'Payment';
  const lines = [];
  if (detailLine.length) lines.push(detailLine.join('  ·  '));
  else if (purposeTitle && payment.description && payment.description !== purposeTitle) lines.push(payment.description);
  if (membership?.startDate && membership?.endDate) lines.push(`Period ${formatDate(membership.startDate, tz)} – ${formatDate(membership.endDate, tz)}`);

  const fee = Number(termFee ?? payment.amount ?? 0);
  const settled = Number(settledAmount ?? net);
  const balance = Math.max(0, Math.round((fee - settled) * 100) / 100);

  const reference = payment.utr || payment.reference || payment.gateway?.paymentId || null;
  const status = payment.status === 'refunded' ? 'REFUNDED' : 'PAID';

  return {
    libraryName: library.name || 'Library',
    libraryInitials: initials(library.name),
    libraryAddress: [library.address, locationText].filter(Boolean).join(', '),
    libraryContact: library.contactNumber ? `Ph ${library.contactNumber}` : '',
    receiptNo: payment.receiptNo || '-',
    date: formatDate(payment.paidAt || payment.createdAt, tz),
    studentName: student.name,
    fatherName: student.fatherName || student.guardianName || null,
    contactLine: [student.mobile ? `+91 ${String(student.mobile).replace(/^(\d{5})(\d{5})$/, '$1 $2')}` : null, memberCode ? `Member ID ${memberCode}` : null].filter(Boolean).join('   ·   '),
    amount: payment.amount,
    refunded,
    net,
    amountWords: amountInWords(payment.status === 'refunded' ? payment.amount : net),
    itemTitle: title,
    itemLines: lines,
    method: METHOD_LABELS[payment.method] || String(payment.method || '-').toUpperCase(),
    reference: reference ? `${payment.utr ? 'UTR' : 'Ref'} ${reference}` : null,
    paidOn: upperMeridiem(formatDateTime(payment.paidAt || payment.createdAt, tz)),
    status,
    termFee: fee,
    settled,
    balance,
    balanceLabel: status === 'REFUNDED' ? 'Status' : 'Balance due',
  };
}

// ------------------------------------------------------------------ drawing helpers

function horizontalGradient(doc, x, y, w, h, from, to, steps = 90) {
  const step = w / steps;
  for (let i = 0; i < steps; i += 1) {
    const t = i / (steps - 1);
    doc.setFillColor(...from.map((c, k) => Math.round(c + (to[k] - c) * t)));
    // Slight overlap avoids hairline gaps between strips in some viewers.
    doc.rect(x + i * step, y, step + 0.6, h, 'F');
  }
}

/** Gradient clipped to a rectangle with only the top corners rounded. */
function gradientTopRounded(doc, x, y, w, h, r, from, to) {
  horizontalGradient(doc, x, y, w, h, from, to);
  // Paint the outside of the two top corners white to fake the rounding.
  doc.setFillColor(255, 255, 255);
  for (const [cx, sx] of [[x + r, -1], [x + w - r, 1]]) {
    const pts = [];
    for (let i = 0; i <= 8; i += 1) {
      const a = (Math.PI / 2) * (i / 8);
      pts.push([cx + sx * r * Math.sin(a), y + r - r * Math.cos(a)]);
    }
    const corner = [cx + sx * r, y];
    polygon(doc, [corner, ...pts], 'F');
  }
}

function polygon(doc, points, style) {
  const [first, ...rest] = points;
  const segments = [];
  let [px, py] = first;
  for (const [x, y] of rest) {
    segments.push([x - px, y - py]);
    px = x;
    py = y;
  }
  doc.lines(segments, first[0], first[1], [1, 1], style, true);
}

/** Rounded rectangle rotated by `deg` around its centre, as a polygon. */
function rotatedRoundedRect(doc, cx, cy, w, h, r, deg, style) {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const pts = [];
  const corners = [
    [w / 2 - r, -h / 2 + r, -90],
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, 90],
    [-w / 2 + r, -h / 2 + r, 180],
  ];
  for (const [ox, oy, start] of corners) {
    for (let i = 0; i <= 6; i += 1) {
      const a = ((start + (90 * i) / 6) * Math.PI) / 180;
      const x = ox + r * Math.cos(a);
      const y = oy + r * Math.sin(a);
      pts.push([cx + x * cos - y * sin, cy + x * sin + y * cos]);
    }
  }
  polygon(doc, pts, style);
}

function label(doc, text, x, y, opts = {}) {
  doc.setFont(FAMILY, 'medium');
  doc.setFontSize(5.4);
  doc.setTextColor(...(opts.color || C.muted));
  doc.text(text.toUpperCase(), x, y, { charSpace: 0.9, ...opts.text });
}

function fitText(doc, text, maxWidth, size, minSize = 6) {
  let s = size;
  doc.setFontSize(s);
  while (s > minSize && doc.getTextWidth(text) > maxWidth) {
    s -= 0.5;
    doc.setFontSize(s);
  }
  return s;
}

/** The library logo as a circular PNG for the header badge, or null when there is none / it can't be read. */
export async function receiptLogo(url) {
  const bytes = await readImage(url);
  if (!bytes) return null;
  try {
    const image = await loadImage(bytes);
    const size = 192;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    const scale = Math.max(size / image.width, size / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
    return canvas.toBuffer('image/png');
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ main

/**
 * Renders the receipt. Extra inputs (all optional): memberCode (e.g. "HQ7K2M-0012"), seatNumber (when the
 * membership has no per-shift seat), settledAmount + termFee (for the balance strip), logo (PNG buffer,
 * already cropped square).
 */
export function receiptPdf(input) {
  const data = receiptContent(input);
  const doc = new jsPDF({ unit: 'pt', format: 'a5' });
  const fonts = loadFonts();
  for (const f of fonts) {
    doc.addFileToVFS(f.file, f.data);
    doc.addFont(f.file, FAMILY, f.style);
  }
  if (!fonts.length) throw new Error('Receipt fonts are missing from assets/fonts');
  doc.setProperties({ title: `Payment receipt ${data.receiptNo}`, author: data.libraryName, creator: 'Smart Library Management System' });

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const L = PAGE_MARGIN;
  const R = W - PAGE_MARGIN;

  // ---- Header band
  const headerH = 106;
  horizontalGradient(doc, 0, 0, W, headerH, C.headerFrom, C.headerTo, 120);
  doc.setGState(new doc.GState({ opacity: 0.07 }));
  doc.setFillColor(255, 255, 255);
  doc.circle(W * 0.52, headerH + 6, 58, 'F');
  doc.circle(W * 0.86, 18, 46, 'F');
  doc.setGState(new doc.GState({ opacity: 1 }));
  doc.setFillColor(255, 255, 255);
  doc.rect(0, headerH, W, 14, 'F'); // keep the decorative circles inside the band

  // Logo / initials badge
  const bx = 45;
  const by = 55;
  doc.setFillColor(...C.ring);
  doc.circle(bx, by, 21, 'F');
  doc.setFillColor(255, 255, 255);
  doc.circle(bx, by, 18.5, 'F');
  if (input.logo) {
    try {
      doc.addImage(input.logo, 'PNG', bx - 16, by - 16, 32, 32);
    } catch {
      input.logo = null;
    }
  }
  if (!input.logo) {
    doc.setFont(FAMILY, 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...C.brown);
    doc.text(data.libraryInitials, bx, by + 4.2, { align: 'center' });
  }

  // Library name + address
  const nameX = 77;
  const nameW = 230;
  doc.setTextColor(255, 255, 255);
  doc.setFont(FAMILY, 'bold');
  fitText(doc, data.libraryName.toUpperCase(), nameW, 12.5, 8.5);
  doc.text(data.libraryName.toUpperCase(), nameX, 47);
  doc.setFont(FAMILY, 'normal');
  doc.setFontSize(6.6);
  const addressLines = doc.splitTextToSize([data.libraryAddress, data.libraryContact].filter(Boolean).join('  ·  '), nameW).slice(0, 3);
  doc.text(addressLines, nameX, 60, { lineHeightFactor: 1.35 });

  // RECEIPT title block
  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(13.5);
  doc.text('RECEIPT', R + 2, 45, { align: 'right', charSpace: 3.2 });
  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(7);
  doc.text(data.receiptNo, R, 61, { align: 'right' });
  doc.setFont(FAMILY, 'normal');
  doc.text(data.date, R, 71, { align: 'right' });

  // ---- Received from + amount card
  let y = 128;
  label(doc, 'Received from', L, y);
  doc.setFont(FAMILY, 'bold');
  doc.setTextColor(...C.ink);
  fitText(doc, data.studentName, 250, 12, 8);
  doc.text(data.studentName, L, y + 16);
  let infoY = y + 30;
  doc.setFont(FAMILY, 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...C.muted);
  if (data.fatherName) {
    doc.text(`Father's name  ${data.fatherName}`, L, infoY);
    infoY += 12;
  }
  if (data.contactLine) doc.text(data.contactLine, L, infoY);

  const cardX = 296;
  const cardW = R - cardX;
  doc.setFillColor(...C.cream);
  doc.setDrawColor(...C.creamBorder);
  doc.setLineWidth(0.6);
  doc.roundedRect(cardX, y - 6, cardW, 54, 7, 7, 'FD');
  label(doc, 'Amount received', cardX + cardW / 2, y + 9, { text: { align: 'center' } });
  doc.setFont(FAMILY, 'bold');
  doc.setTextColor(...C.amount);
  const shown = data.status === 'REFUNDED' ? data.amount : data.net;
  fitText(doc, inr(shown), cardW - 16, 18, 10);
  doc.text(inr(shown), cardX + cardW / 2, y + 33, { align: 'center' });

  // ---- Amount in words
  y = 189;
  doc.setFillColor(...C.cream);
  doc.rect(L, y, R - L, 23, 'F');
  doc.setFillColor(...C.accent);
  doc.rect(L, y, 1.8, 23, 'F');
  doc.setFont(FAMILY, 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...C.ink);
  doc.text(data.amountWords, L + 11, y + 14.5, { maxWidth: R - L - 20 });

  // ---- Description table
  y = 226;
  const tableTop = y;
  const headH = 18;
  gradientTopRounded(doc, L, y, R - L, headH, 6, C.tableFrom, C.tableTo);
  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(5.6);
  doc.setTextColor(255, 255, 255);
  doc.text('DESCRIPTION', L + 11, y + 11.6, { charSpace: 0.9 });
  doc.text('AMOUNT', R - 10, y + 11.6, { align: 'right', charSpace: 0.9 });
  y += headH;

  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(7.8);
  doc.setTextColor(...C.ink);
  const titleLines = doc.splitTextToSize(data.itemTitle, R - L - 90).slice(0, 2);
  doc.text(titleLines, L + 11, y + 14);
  doc.text(inr(data.amount), R - 10, y + 14, { align: 'right' });
  let rowY = y + 14 + (titleLines.length - 1) * 10;
  doc.setFont(FAMILY, 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(...C.muted);
  for (const line of data.itemLines) {
    for (const part of doc.splitTextToSize(line, R - L - 30).slice(0, 2)) {
      rowY += 10;
      doc.text(part, L + 11, rowY);
    }
  }
  if (data.reference) {
    rowY += 10;
    doc.text(data.reference, L + 11, rowY);
  }
  if (data.refunded > 0) {
    rowY += 15;
    doc.setFont(FAMILY, 'medium');
    doc.setFontSize(7.2);
    doc.setTextColor(...C.red);
    doc.text('Refunded', L + 11, rowY);
    doc.text(`– ${inr(data.refunded)}`, R - 10, rowY, { align: 'right' });
  }
  y = rowY + 12;

  const totalH = 28;
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.6);
  doc.setFillColor(...C.cream);
  doc.rect(L, y, R - L, totalH - 6, 'F');
  doc.roundedRect(L, y, R - L, totalH, 6, 6, 'F');
  doc.line(L, y, R, y);
  doc.setFont(FAMILY, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...C.ink);
  doc.text(data.refunded > 0 ? 'Net received' : 'Total received', L + 11, y + 17.5);
  doc.setTextColor(...C.amount);
  doc.text(inr(data.net), R - 10, y + 17.5, { align: 'right' });
  const tableBottom = y + totalH;
  doc.setDrawColor(...C.creamBorder);
  doc.roundedRect(L, tableTop, R - L, tableBottom - tableTop, 6, 6, 'S');

  // ---- Payment mode / paid on / stamp
  y = Math.max(tableBottom + 32, 350);
  label(doc, 'Payment mode', L, y);
  label(doc, 'Paid on', 154, y);
  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(8);
  doc.setTextColor(...C.ink);
  doc.text(data.method, L, y + 14);
  doc.text(data.paidOn, 154, y + 14);

  const stampColor = data.status === 'REFUNDED' ? C.red : C.stamp;
  const scx = 336;
  const scy = y + 7;
  const stampW = data.status === 'REFUNDED' ? 92 : 70;
  doc.setDrawColor(...stampColor);
  doc.setLineWidth(1.6);
  rotatedRoundedRect(doc, scx, scy, stampW, 30, 5, -12, 'S');
  doc.setLineWidth(0.6);
  rotatedRoundedRect(doc, scx, scy, stampW - 7, 23, 3.5, -12, 'S');
  doc.setFont(FAMILY, 'bold');
  doc.setFontSize(data.status === 'REFUNDED' ? 12 : 15);
  doc.setTextColor(...stampColor);
  const sText = data.status;
  const charSpace = 2.6;
  const tw = doc.getTextWidth(sText) + charSpace * (sText.length - 1);
  const rad = (12 * Math.PI) / 180;
  // Start point so the rotated text is centred on the stamp (baseline ~ 0.35em below centre).
  const ox = -tw / 2;
  const oy = (data.status === 'REFUNDED' ? 12 : 15) * 0.35;
  const sx = scx + ox * Math.cos(rad) + oy * Math.sin(rad);
  const sy = scy - ox * Math.sin(rad) + oy * Math.cos(rad);
  doc.text(sText, sx, sy, { angle: 12, charSpace });

  // ---- Term fee / settled / balance strip
  y += 49;
  const stripH = 41;
  doc.setFillColor(...C.greenBg);
  doc.roundedRect(L, y, R - L, stripH, 6, 6, 'F');
  const cols = [L + 11, 152, 267];
  label(doc, 'Term fee', cols[0], y + 13);
  label(doc, 'Settled so far', cols[1], y + 13);
  label(doc, data.balanceLabel, cols[2], y + 13);
  doc.setFont(FAMILY, 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...C.ink);
  doc.text(inr(data.termFee), cols[0], y + 27);
  doc.text(inr(data.settled), cols[1], y + 27);
  if (data.status === 'REFUNDED') {
    doc.setTextColor(...C.red);
    doc.text('Refunded', cols[2], y + 27);
  } else if (data.balance > 0) {
    doc.setTextColor(...C.red);
    doc.text(inr(data.balance), cols[2], y + 27);
  } else {
    doc.setTextColor(...C.green);
    doc.text('Nil — fully paid', cols[2], y + 27);
  }

  // ---- Footer
  const footY = H - 61;
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.6);
  doc.line(L, footY, R, footY);
  doc.setFont(FAMILY, 'semibold');
  doc.setFontSize(8.2);
  doc.setTextColor(...C.brown);
  doc.text('Thank you! Keep studying, keep shining.', W / 2, footY + 15, { align: 'center' });
  doc.setFont(FAMILY, 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(...C.muted);
  doc.text('This is a computer-generated receipt and does not need a signature.', W / 2, footY + 27, { align: 'center' });
  doc.text('Created with Smart Library Management System', W / 2, footY + 38, { align: 'center' });
  horizontalGradient(doc, 0, H - 7, W, 7, C.headerFrom, C.headerTo, 120);

  return Buffer.from(doc.output('arraybuffer'));
}
