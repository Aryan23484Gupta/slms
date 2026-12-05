import { useEffect, useState } from 'react';
import { Button, Sheet, TextField } from './ui';
import { AppText } from './ui/Text';

/**
 * Confirmation that asks for a reason (cancel, decline, remove, reject). The reason is stored in
 * the history and sent to the student, so it is required unless `optional` is set.
 */
export function ReasonSheet({ visible, title, message, label = 'Reason', confirmLabel = 'Confirm', tone = 'danger', optional = false, minLength = 3, onConfirm, onClose }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) setReason('');
  }, [visible]);
  const valid = optional || reason.trim().length >= minLength;
  const submit = async () => {
    setBusy(true);
    try {
      await onConfirm(reason.trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      visible={visible}
      onClose={busy ? undefined : onClose}
      title={title}
      footer={
        <Button variant={tone === 'danger' ? 'danger' : 'primary'} onPress={submit} loading={busy} disabled={!valid}>
          {confirmLabel}
        </Button>
      }
    >
      {message ? <AppText>{message}</AppText> : null}
      <TextField label={label} required={!optional} value={reason} onChangeText={setReason} multiline maxLength={300} hint={optional ? undefined : `At least ${minLength} characters`} />
    </Sheet>
  );
}
