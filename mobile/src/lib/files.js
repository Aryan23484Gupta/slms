import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import api, { getAuthToken } from '../api/client';
import { API_URL } from '../config';

const safeName = (value) => String(value || 'file').replace(/[^\w.-]+/g, '_');

/**
 * Downloads a PDF receipt with the user's session and opens the system share sheet,
 * from where it can be saved, printed or sent (WhatsApp, email, Drive...).
 */
export async function shareReceipt(payment) {
  const path = `/payments/receipt/${payment._id}`;
  if (Platform.OS === 'web') {
    const response = await api.get(path, { responseType: 'blob' });
    const href = URL.createObjectURL(response.data);
    globalThis.open?.(href, '_blank');
    return href;
  }
  const target = new File(Paths.cache, `receipt-${safeName(payment.receiptNo || payment._id)}.pdf`);
  let file;
  try {
    file = await File.downloadFileAsync(`${API_URL}${path}`, target, {
      headers: { Authorization: `Bearer ${getAuthToken()}` },
      idempotent: true,
    });
  } catch (err) {
    const status = String(err?.message || '').match(/\b(4\d\d|5\d\d)\b/)?.[1];
    if (status === '400' || status === '404') throw new Error('A receipt is available once the payment is confirmed.', { cause: err });
    throw new Error("Couldn't download the receipt. Check your connection and try again.", { cause: err });
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Payment receipt' });
  }
  return file.uri;
}

/**
 * Downloads a file the API serves only to signed-in users (ID card, payment screenshot) into
 * the app cache and returns its local URI. On web it returns an object URL.
 */
export async function downloadToCache(path, filename, { params } = {}) {
  const query = params ? `?${new URLSearchParams(params).toString()}` : '';
  if (Platform.OS === 'web') {
    const response = await api.get(path, { params, responseType: 'blob' });
    return URL.createObjectURL(response.data);
  }
  const target = new File(Paths.cache, safeName(filename));
  try {
    const file = await File.downloadFileAsync(`${API_URL}${path}${query}`, target, {
      headers: { Authorization: `Bearer ${getAuthToken()}` },
      idempotent: true,
    });
    return file.uri;
  } catch (err) {
    const status = String(err?.message || '').match(/\b(4\d\d|5\d\d)\b/)?.[1];
    if (status === '403') throw new Error('You are not allowed to open this file.', { cause: err });
    if (status === '404') throw new Error('The file was not found.', { cause: err });
    throw new Error("Couldn't download the file. Check your connection and try again.", { cause: err });
  }
}

/**
 * Downloads the ID card as PNG or PDF and opens the share sheet (save to Files/Photos, print,
 * WhatsApp...). `basePath` is /me/id-card or /students/:id/id-card.
 */
export async function shareIdCard(basePath, format, name) {
  const filename = `id-card-${safeName(name || 'member')}.${format}`;
  const uri = await downloadToCache(`${basePath}/download`, filename, { params: { format } });
  if (Platform.OS === 'web') {
    const a = globalThis.document?.createElement('a');
    if (a) {
      a.href = uri;
      a.download = filename;
      a.click();
    }
    return uri;
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, format === 'pdf' ? { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'ID card' } : { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'ID card' });
  }
  return uri;
}

const EXPORT_TYPES = {
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
  xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', UTI: 'org.openxmlformats.spreadsheetml.sheet' },
};

/**
 * Downloads a report or list export (PDF or Excel) with the same filters as the screen and opens
 * the share sheet, from where it can be saved to Files, printed or sent.
 */
export async function shareExport(path, params, filename, format) {
  const clean = Object.fromEntries(Object.entries({ ...params, format }).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  delete clean.page;
  delete clean.limit;
  const name = `${safeName(filename)}.${format}`;
  const uri = await downloadToCache(path, name, { params: clean });
  if (Platform.OS === 'web') {
    const a = globalThis.document?.createElement('a');
    if (a) {
      a.href = uri;
      a.download = name;
      a.click();
    }
    return uri;
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { ...EXPORT_TYPES[format], dialogTitle: filename });
  }
  return uri;
}
