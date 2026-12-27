import { useCallback, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { canSaveToPhone, fetchDocument, receiptDocument, saveToPhone, shareDocument } from '../lib/files';
import { setOpenDocument } from '../lib/openDocument';

/**
 * Open, save and share documents (receipts, ID cards, reports). Every function shows its own errors.
 * - open(doc) / openReceipt(payment): shows the PDF inside the app.
 * - save(doc) / saveReceipt(payment): saves the file in the phone's storage.
 * - share(doc): the system share sheet.
 * `busy` is true while a save or share is running.
 */
export function useDocuments() {
  const toast = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  const role = user?.role;
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const run = useCallback(
    async (task) => {
      if (running.current) return; // a second tap while the first is still working
      running.current = true;
      setBusy(true);
      try {
        await task();
      } catch (err) {
        toast.error(err?.message || 'Something went wrong. Please try again.');
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [toast],
  );

  const share = useCallback((doc, { localUri } = {}) => run(() => shareDocument(doc, localUri)), [run]);

  const save = useCallback(
    (doc, { localUri, offerShare = true } = {}) =>
      run(async () => {
        if (!canSaveToPhone) {
          await shareDocument(doc, localUri);
          return;
        }
        const uri = localUri || (await fetchDocument(doc));
        const folder = await saveToPhone(doc, {
          localUri: uri,
          askFolder: () =>
            confirm({
              title: 'Choose where to save',
              message: 'On the next screen tap "Use this folder", then "Allow". You only do this once. After that, every download goes straight to that folder.',
              confirmLabel: 'Choose folder',
            }),
        });
        if (!folder) {
          toast.info('Not saved. Choose a folder to keep downloads on your phone.');
          return;
        }
        if (!offerShare) {
          toast.success(`Saved to ${folder}`);
          return;
        }
        const wantsShare = await confirm({ title: 'Saved to your phone', message: `${doc.filename} is in ${folder}.`, confirmLabel: 'Share', cancelLabel: 'Done' });
        if (wantsShare) await shareDocument(doc, uri);
      }),
    [run, confirm, toast],
  );

  const open = useCallback(
    (doc) => {
      if (Platform.OS === 'web') return share(doc);
      setOpenDocument(doc);
      router.push(`/${role}/document`);
      return undefined;
    },
    [role, share],
  );

  const openReceipt = useCallback(async (payment) => open(receiptDocument(payment)), [open]);
  const saveReceipt = useCallback((payment) => save(receiptDocument(payment)), [save]);

  return { open, save, share, openReceipt, saveReceipt, busy };
}
