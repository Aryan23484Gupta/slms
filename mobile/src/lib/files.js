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
