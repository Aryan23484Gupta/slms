import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { Seat, User } from '../models/index.js';
import { shiftTimeText } from './shifts.js';
import { config } from '../config/env.js';
import { formatDate } from '../utils/dates.js';
import { readImage } from './storage.js';

/*
 * Student ID cards are rendered on the server so the website and the Android app download exactly the
 * same PNG/PDF. The QR code holds only a verification URL with a random token: no personal data.
 */

const FONT_DIR = path.join(config.root, 'assets', 'fonts');
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  for (const [file, alias] of [
    ['Inter_400Regular.ttf', 'CardSans'],
    ['Inter_600SemiBold.ttf', 'CardSansSemi'],
    ['Inter_700Bold.ttf', 'CardSansBold'],
  ]) {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, alias);
  }
  fontsReady = true;
}

export const CARD_STATUSES = ['active', 'suspended', 'expired', 'cancelled', 'inactive'];

/** Human-friendly unique membership ID: <library join code>-<zero-padded member number>. */
export function membershipCode(library, student) {
  if (!student?.memberNo) return `${library.code}-${String(student?._id || '').slice(-6).toUpperCase()}`;
  return `${library.code}-${String(student.memberNo).padStart(4, '0')}`;
}

/** Parses "HQ7K2M-0012" back to member number 12 when the prefix is this library's code. */
export function memberNoFromCode(library, text) {
  const match = String(text || '').trim().toUpperCase().match(/^([A-Z0-9]{4,10})-0*(\d{1,9})$/);
  if (!match || match[1] !== String(library.code).toUpperCase()) return null;
  return Number(match[2]);
}

/**
 * Status printed on the card and reported by QR verification. Always derived from the live database
 * record, so a cancelled or expired membership can never show as active.
 */
export function cardStatus(student, now = new Date()) {
  if (!student || !student.isActive || student.enrollment?.status === 'removed') return 'inactive';
  const m = student.membership || {};
  if (m.status === 'active') return m.endDate && new Date(m.endDate) < now ? 'expired' : 'active';
  if (m.status === 'suspended') return 'suspended';
  if (m.status === 'expired') return 'expired';
  if (m.status === 'cancelled') return 'cancelled';
  return 'inactive';
}

/** Returns the student's card token, creating an unguessable one (192 bits) the first time. */
export async function ensureCardToken(studentId) {
  const existing = await User.findById(studentId).select('+cardToken').lean();
  if (existing?.cardToken) return existing.cardToken;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const token = crypto.randomBytes(24).toString('base64url');
    try {
      const updated = await User.findOneAndUpdate(
        { _id: studentId, $or: [{ cardToken: { $exists: false } }, { cardToken: null }] },
        { $set: { cardToken: token } },
        { returnDocument: 'after', projection: { cardToken: 1 } },
      ).select('+cardToken');
      if (updated?.cardToken) return updated.cardToken;
      const again = await User.findById(studentId).select('+cardToken').lean();
      if (again?.cardToken) return again.cardToken;
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  throw new Error('Could not create an ID card token');
}

/** Issues a new token so previously printed/downloaded cards stop verifying. */
export async function rotateCardToken(studentId) {
  const token = crypto.randomBytes(24).toString('base64url');
  await User.updateOne({ _id: studentId }, { $set: { cardToken: token } });
  return token;
}

export const isCardToken = (token) => typeof token === 'string' && /^[A-Za-z0-9_-]{32}$/.test(token);

export function verifyUrl(token) {
  return `${config.verifyBaseUrl}/verify/${token}`;
}

/** Plain data shown on the card (also returned to the apps so they can show an accessible preview). */
export async function idCardData({ library, student, locationText }) {
  const token = await ensureCardToken(student._id);
  const status = cardStatus(student);
  const m = student.membership || {};
  const tz = library.timezone;
  const current = ['active', 'upcoming', 'suspended', 'pending'].includes(m.status);
  const shifts = current ? m.shifts || [] : [];
  let seatNumber = shifts.map((s) => s.seatNumber).filter(Boolean).join(', ') || null;
  if (!seatNumber && current) {
    const seat = await Seat.findOne({ library: library._id, reservedFor: student._id }).select('number').lean();
    seatNumber = seat?.number || null;
  }
  return {
    libraryName: library.name,
    libraryLogo: library.logo || null,
    libraryAddress: [library.address, locationText].filter(Boolean).join(', '),
    libraryContact: library.contactNumber,
    studentName: student.name,
    studentPhoto: student.avatar || null,
    mobile: student.mobile,
    membershipId: membershipCode(library, student),
    memberNo: student.memberNo,
    planName: m.planName || null,
    seatNumber,
    shiftName: shifts.length ? shifts.map((s) => s.name).join(' + ') : current ? 'Full day' : null,
    shiftTiming: shifts.length ? shifts.map((s) => shiftTimeText(s)).join(', ') : null,
    shifts: shifts.map((s) => ({ name: s.name, startTime: s.startTime, endTime: s.endTime, timeText: shiftTimeText(s), seatNumber: s.seatNumber || null })),
    startDate: m.startDate || null,
    endDate: m.endDate || null,
    startDateText: m.startDate ? formatDate(m.startDate, tz) : '-',
    endDateText: m.endDate ? formatDate(m.endDate, tz) : '-',
    status,
    verifyUrl: verifyUrl(token),
  };
}

// ------------------------------------------------------------------ rendering

const W = 1012; // CR80 card (85.6 x 54 mm) at ~300 dpi
const H = 638;
const SCALE = 2; // rendered at 2x (~600 dpi) so print and QR stay sharp
const BRAND = '#2563eb';
const BRAND_DARK = '#1e3a8a';
const INK = '#0f172a';
const MUTED = '#64748b';
const STATUS_STYLE = {
  active: { label: 'ACTIVE', bg: '#dcfce7', fg: '#15803d' },
  expired: { label: 'EXPIRED', bg: '#fee2e2', fg: '#b91c1c' },
  suspended: { label: 'SUSPENDED', bg: '#ffedd5', fg: '#c2410c' },
  cancelled: { label: 'CANCELLED', bg: '#f1f5f9', fg: '#475569' },
  inactive: { label: 'INACTIVE', bg: '#fef3c7', fg: '#b45309' },
};

async function loadUploadImage(url) {
  const data = await readImage(url); // local /uploads file or Supabase Storage object
  if (!data) return null;
  try {
    return await loadImage(data);
  } catch {
    return null;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draws `text` shrinking the font until it fits `maxWidth` (min size), adding an ellipsis if needed. */
function fitText(ctx, text, x, y, maxWidth, { size, min = 14, family = 'CardSans', color = INK }) {
  let s = size;
  let value = String(text ?? '');
  ctx.fillStyle = color;
  for (; s >= min; s -= 1) {
    ctx.font = `${s}px ${family}`;
    if (ctx.measureText(value).width <= maxWidth) break;
  }
  if (ctx.measureText(value).width > maxWidth) {
    while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
    value = `${value}…`;
  }
  ctx.fillText(value, x, y);
}

function drawImageCover(ctx, img, x, y, w, h) {
  const ratio = Math.max(w / img.width, h / img.height);
  const sw = w / ratio;
  const sh = h / ratio;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

function drawQr(ctx, text, x, y, size) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const quiet = 2;
  const cell = size / (count + quiet * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = INK;
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.modules.get(row, col)) ctx.fillRect(x + (col + quiet) * cell, y + (row + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
}

/** Renders the front side of the ID card as a PNG buffer. */
export async function renderIdCardPng(data) {
  ensureFonts();
  const canvas = createCanvas(W * SCALE, H * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  // Card background with rounded corners.
  roundRect(ctx, 0, 0, W, H, 36);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Header band.
  const header = 150;
  const grad = ctx.createLinearGradient(0, 0, W, header);
  grad.addColorStop(0, BRAND);
  grad.addColorStop(1, BRAND_DARK);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, header);
  // Subtle decorative arc.
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.arc(W - 60, -40, 190, 0, Math.PI * 2);
  ctx.fill();

  // Logo tile.
  const logo = await loadUploadImage(data.libraryLogo);
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 40, 28, 94, 94, 20);
  ctx.fill();
  if (logo) {
    ctx.save();
    roundRect(ctx, 46, 34, 82, 82, 16);
    ctx.clip();
    drawImageCover(ctx, logo, 46, 34, 82, 82);
    ctx.restore();
  } else {
    ctx.fillStyle = BRAND;
    ctx.font = '40px CardSansBold';
    ctx.textAlign = 'center';
    ctx.fillText(initials(data.libraryName), 87, 90);
    ctx.textAlign = 'left';
  }
  fitText(ctx, data.libraryName, 156, 74, W - 156 - 40, { size: 40, min: 22, family: 'CardSansBold', color: '#ffffff' });
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '19px CardSansSemi';
  ctx.fillText('STUDENT IDENTITY CARD', 158, 110);

  // Photo.
  const px = 40;
  const py = 182;
  const pw = 220;
  const ph = 270;
  ctx.fillStyle = '#e2e8f0';
  roundRect(ctx, px - 4, py - 4, pw + 8, ph + 8, 22);
  ctx.fill();
  const photo = await loadUploadImage(data.studentPhoto);
  ctx.save();
  roundRect(ctx, px, py, pw, ph, 18);
  ctx.clip();
  if (photo) drawImageCover(ctx, photo, px, py, pw, ph);
  else {
    ctx.fillStyle = '#eff6ff';
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = BRAND;
    ctx.font = '84px CardSansBold';
    ctx.textAlign = 'center';
    ctx.fillText(initials(data.studentName), px + pw / 2, py + ph / 2 + 30);
    ctx.textAlign = 'left';
  }
  ctx.restore();

  // Details.
  const dx = 290;
  const detailsWidth = 430;
  fitText(ctx, data.studentName, dx, 222, detailsWidth, { size: 38, min: 22, family: 'CardSansBold' });
  // Two columns: ID / mobile, shift / seat, shift timing (full width), valid from / valid till.
  const half = (detailsWidth - 20) / 2;
  const rows = [
    [['Membership ID', data.membershipId], ['Mobile', data.mobile ? `+91 ${data.mobile}` : '-']],
    [['Shift', data.shiftName || '-'], ['Seat', data.seatNumber || '-']],
    [['Shift timing', data.shiftTiming || (data.shiftName ? 'Library hours' : '-')]],
    [['Valid from', data.startDateText], ['Valid till', data.endDateText]],
  ];
  let ry = 262;
  for (const row of rows) {
    row.forEach(([label, value], i) => {
      const x = dx + i * (half + 20);
      const width = row.length === 1 ? detailsWidth : half;
      ctx.fillStyle = MUTED;
      ctx.font = '16px CardSansSemi';
      ctx.fillText(label.toUpperCase(), x, ry);
      fitText(ctx, value, x, ry + 28, width, { size: 24, min: 14, family: 'CardSansSemi' });
    });
    ry += 64;
  }
  // Status pill.
  const st = STATUS_STYLE[data.status] || STATUS_STYLE.inactive;
  ctx.font = '20px CardSansBold';
  const pillW = ctx.measureText(st.label).width + 60;
  ctx.fillStyle = st.bg;
  roundRect(ctx, px, py + ph + 26, Math.max(pillW, pw), 46, 23);
  ctx.fill();
  ctx.fillStyle = st.fg;
  ctx.beginPath();
  ctx.arc(px + 26, py + ph + 49, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillText(st.label, px + 44, py + ph + 56);

  // QR code.
  const qrSize = 230;
  const qx = W - qrSize - 40;
  const qy = 190;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  roundRect(ctx, qx - 10, qy - 10, qrSize + 20, qrSize + 20, 18);
  ctx.fill();
  ctx.stroke();
  drawQr(ctx, data.verifyUrl, qx, qy, qrSize);
  ctx.fillStyle = MUTED;
  ctx.font = '17px CardSansSemi';
  ctx.textAlign = 'center';
  ctx.fillText('Scan at the library desk', qx + qrSize / 2, qy + qrSize + 40);
  ctx.textAlign = 'left';

  // Footer.
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, H - 64, W, 64);
  ctx.fillStyle = BRAND;
  ctx.fillRect(0, H - 64, W, 4);
  const footer = [data.libraryAddress, data.libraryContact ? `Ph ${data.libraryContact}` : null].filter(Boolean).join('  ·  ');
  fitText(ctx, footer, 40, H - 24, W - 80, { size: 18, min: 12, family: 'CardSans', color: MUTED });

  ctx.restore();
  // Card outline.
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  roundRect(ctx, 1, 1, W - 2, H - 2, 36);
  ctx.stroke();

  return canvas.toBuffer('image/png');
}

/** PDF with the card at its real printed size (CR80: 85.6 x 54 mm), ready to print and laminate. */
export function idCardPdf(png, data) {
  const doc = new jsPDF({ unit: 'mm', format: [85.6, 54], orientation: 'landscape' });
  doc.setProperties({ title: `ID card - ${data.studentName}`, subject: `${data.libraryName} student ID card`, creator: 'Smart Library' });
  doc.addImage(png.toString('base64'), 'PNG', 0, 0, 85.6, 54, undefined, 'FAST');
  doc.link(85.6 - 23, 15, 21, 21, { url: data.verifyUrl });
  return Buffer.from(doc.output('arraybuffer'));
}
