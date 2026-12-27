import { Platform } from 'react-native';
import { File, FileMode, Paths } from 'expo-file-system';
import { StorageAccessFramework } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import api, { getAuthToken } from '../api/client';
import { API_URL } from '../config';
import { saveInChosenFolder } from './saveFolder';
import { KEYS, storage } from './storage';

const safeName = (value) => String(value || 'file').replace(/[^\w.-]+/g, '_');

const MIME = {
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
  png: { mimeType: 'image/png', UTI: 'public.png' },
  xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', UTI: 'org.openxmlformats.spreadsheetml.sheet' },
};

/*
 * A "document" is a file the API makes for the signed-in user: { path, params, filename, format, title }.
 * hooks/useDocuments.js opens it in the app, saves it to the phone or shares it.
 */
export const receiptDocument = (payment) => ({
  path: `/payments/receipt/${payment._id}`,
  filename: `receipt-${safeName(payment.receiptNo || payment._id)}.pdf`,
  format: 'pdf',
  title: 'Payment receipt',
  missing: 'A receipt is available once the payment is confirmed.',
});

/** `basePath` is /me/id-card or /students/:id/id-card. */
export const idCardDocument = (basePath, format, name) => ({
  path: `${basePath}/download`,
  params: { format },
  filename: `id-card-${safeName(name || 'member')}.${format}`,
  format,
  title: 'ID card',
});

/** A report or list export with the same filters as the screen, without its paging. */
export function exportDocument(path, params, filename, format) {
  const clean = Object.fromEntries(Object.entries({ ...params, format }).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  delete clean.page;
  delete clean.limit;
  return { path, params: clean, filename: `${safeName(filename)}.${format}`, format, title: filename };
}

/** Downloads a document into the app cache and returns its local URI. */
export const fetchDocument = (doc) => downloadToCache(doc.path, doc.filename, { params: doc.params, missing: doc.missing });

/** Opens the system share sheet (WhatsApp, email, print...). On web the file is downloaded. */
export async function shareDocument(doc, localUri) {
  const uri = localUri || (await fetchDocument(doc));
  if (Platform.OS === 'web') {
    const a = globalThis.document?.createElement('a');
    if (a) {
      a.href = uri;
      a.download = doc.filename;
      a.click();
    }
    return uri;
  }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { ...MIME[doc.format], dialogTitle: doc.title });
  return uri;
}

/** Shares a payment's PDF receipt. */
export const shareReceipt = (payment) => shareDocument(receiptDocument(payment));

/** The file as base64, for the PDF screen. */
export const readBase64 = (uri) => new File(uri).base64();

const isAndroid = Platform.OS === 'android';
/** Only Android lets an app write into a folder the user picked. Elsewhere "download" means the share sheet. */
export const canSaveToPhone = isAndroid;

/**
 * Writes into a file that was just created in the user's folder, through a direct handle to that file.
 * On some phones the other File calls (write, size, delete) and the legacy ones resolve such a file to the
 * FOLDER around it, so they fail or, for delete, could remove the user's folder. Do not use them here.
 */
async function writeOpenFile(target, bytes) {
  const handle = new File(target).open(FileMode.WriteOnly);
  try {
    await handle.writeBytes(bytes);
    const { size } = handle; // null when the storage can't tell
    if (size !== null && size !== undefined && size !== bytes.length) throw new Error('the file was not written completely');
  } finally {
    handle.close();
  }
}

/**
 * Saves a document in the phone's own storage, in the folder the user chose the first time.
 * `askFolder` explains the folder picker; it resolves to false when the user backs out.
 * Returns the folder's name, or null when nothing was saved because the user cancelled.
 */
export async function saveToPhone(doc, { localUri, askFolder }) {
  const uri = localUri || (await fetchDocument(doc));
  const bytes = await new File(uri).bytes();
  const SAF = StorageAccessFramework;
  return saveInChosenFolder({
    getFolder: () => storage.get(KEYS.downloadFolder),
    setFolder: (folder) => (folder ? storage.set(KEYS.downloadFolder, folder) : storage.remove(KEYS.downloadFolder)),
    pickFolder: async () => {
      if (!(await askFolder())) return null;
      const picked = await SAF.requestDirectoryPermissionsAsync(SAF.getUriForDirectoryInRoot('Documents'));
      return picked.granted ? picked.directoryUri : null;
    },
    createFile: (folder) => SAF.createFileAsync(folder, doc.filename, MIME[doc.format].mimeType),
    writeFile: (target) => writeOpenFile(target, bytes),
  });
}

/**
 * Downloads a file the API serves only to signed-in users (ID card, payment screenshot) into
 * the app cache and returns its local URI. On web it returns an object URL.
 */
export async function downloadToCache(path, filename, { params, missing } = {}) {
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
    if (missing && (status === '400' || status === '404')) throw new Error(missing, { cause: err });
    if (status === '403') throw new Error('You are not allowed to open this file.', { cause: err });
    if (status === '404') throw new Error('The file was not found.', { cause: err });
    throw new Error("Couldn't download the file. Check your connection and try again.", { cause: err });
  }
}
