import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { formatDate, formatDateTime } from '../utils/dates.js';
import { setContentDisposition } from '../utils/http.js';

const BRAND = [37, 99, 235];
const INK = [15, 23, 42];
const MUTED = [100, 116, 139];

// Built-in PDF fonts cannot render the rupee symbol, so PDFs use "Rs.".
export const rupees = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const cell = (value) => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return formatDateTime(value);
  return String(value);
};

function addFooters(doc) {
  const pages = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text('Smart Library Management System', 40, height - 20);
    doc.text(`Page ${i} of ${pages}`, width - 40, height - 20, { align: 'right' });
  }
}

/** Generic tabular report as a PDF. columns: [{ header, key }] ; rows: plain objects. */
export function tablePdf({ title, subtitle, libraryName, columns, rows, summary = [], orientation }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: orientation || (columns.length > 6 ? 'landscape' : 'portrait') });
  const width = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...INK);
  doc.text(title, 40, 46);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED);
  if (libraryName) doc.text(libraryName, 40, 62);
  if (subtitle) doc.text(subtitle, 40, 76);
  doc.text(`Generated ${formatDateTime(new Date())}`, width - 40, 46, { align: 'right' });

  let y = 92;
  if (summary.length) {
    autoTable(doc, {
      startY: y,
      body: summary.map(([label, value]) => [label, cell(value)]),
      theme: 'plain',
      styles: { fontSize: 9.5, cellPadding: 3, textColor: INK },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 170 } },
      margin: { left: 40, right: 40 },
    });
    y = doc.lastAutoTable.finalY + 12;
  }
  autoTable(doc, {
    startY: y,
    head: [columns.map((c) => c.header)],
    body: rows.length ? rows.map((r) => columns.map((c) => cell(r[c.key]))) : [[{ content: 'No records for the selected filters', colSpan: columns.length }]],
    styles: { fontSize: 8.5, cellPadding: 4, overflow: 'linebreak', textColor: INK },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 40, right: 40, bottom: 40 },
  });
  addFooters(doc);
  return Buffer.from(doc.output('arraybuffer'));
}

/** Generic tabular report as an Excel workbook. */
export async function tableXlsx({ title, subtitle, libraryName, columns, rows, summary = [], sheetName = 'Report' }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Smart Library Management System';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  sheet.addRow([title]).font = { bold: true, size: 14 };
  if (libraryName) sheet.addRow([libraryName]);
  if (subtitle) sheet.addRow([subtitle]);
  sheet.addRow([`Generated ${formatDateTime(new Date())}`]).font = { italic: true, color: { argb: 'FF64748B' } };
  for (const [label, value] of summary) sheet.addRow([label, value]).getCell(1).font = { bold: true };
  sheet.addRow([]);
  const header = sheet.addRow(columns.map((c) => c.header));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
  });
  for (const row of rows) sheet.addRow(columns.map((c) => (row[c.key] === undefined || row[c.key] === null ? '' : row[c.key])));
  columns.forEach((c, i) => {
    const column = sheet.getColumn(i + 1);
    column.width = c.width || Math.min(40, Math.max(12, c.header.length + 4));
    if (c.numFmt) column.numFmt = c.numFmt;
  });
  sheet.views = [{ state: 'frozen', ySplit: header.number }];
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function sendTableExport(res, format, options) {
  const isPdf = format === 'pdf';
  const buffer = isPdf ? tablePdf(options) : await tableXlsx(options);
  res.setHeader('Content-Type', isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  setContentDisposition(res, `${options.filename || 'report'}.${isPdf ? 'pdf' : 'xlsx'}`);
  res.send(buffer);
}

/** Payment receipt PDF. */
export function receiptPdf({ library, student, payment, membership, locationText }) {
  const tz = library.timezone;
  const doc = new jsPDF({ unit: 'pt', format: 'a5' });
  const width = doc.internal.pageSize.getWidth();

  doc.setFillColor(...BRAND);
  doc.rect(0, 0, width, 70, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(library.name, 30, 32, { maxWidth: width - 160 });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text([library.address, locationText, `Phone: ${library.contactNumber}`].filter(Boolean).join('\n'), 30, 46, { maxWidth: width - 160 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(payment.status === 'refunded' ? 'RECEIPT (REFUNDED)' : 'PAYMENT RECEIPT', width - 30, 32, { align: 'right' });

  doc.setTextColor(...INK);
  autoTable(doc, {
    startY: 90,
    theme: 'plain',
    styles: { fontSize: 9.5, cellPadding: 3.5, textColor: INK },
    columnStyles: { 0: { textColor: MUTED, cellWidth: 120 }, 1: { fontStyle: 'bold' } },
    body: [
      ['Receipt No.', payment.receiptNo || '-'],
      ['Date', formatDateTime(payment.paidAt || payment.createdAt, tz)],
      ['Student', student.name],
      ['Member No.', student.memberNo ? String(student.memberNo) : '-'],
      ['Mobile', student.mobile],
      ['Payment for', payment.description || payment.purpose],
      ...(membership ? [['Validity', `${formatDate(membership.startDate, tz)} to ${formatDate(membership.endDate, tz)}`]] : []),
      ['Payment method', payment.method.toUpperCase()],
      ...(payment.reference ? [['Reference', payment.reference]] : []),
      ...(payment.gateway?.paymentId ? [['Gateway payment ID', payment.gateway.paymentId]] : []),
    ],
    margin: { left: 30, right: 30 },
  });

  let y = doc.lastAutoTable.finalY + 14;
  doc.setDrawColor(226, 232, 240);
  doc.line(30, y, width - 30, y);
  y += 22;
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Amount paid', 30, y);
  doc.text(rupees(payment.amount), width - 30, y, { align: 'right' });
  if (payment.refundedAmount > 0) {
    y += 18;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(220, 38, 38);
    doc.text('Refunded', 30, y);
    doc.text(`- ${rupees(payment.refundedAmount)}`, width - 30, y, { align: 'right' });
    doc.setTextColor(...INK);
  }
  y += 34;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text('This is a computer-generated receipt and does not require a signature.', 30, y);
  doc.text(`Library ID: ${library.libraryId}`, 30, y + 12);
  return Buffer.from(doc.output('arraybuffer'));
}
