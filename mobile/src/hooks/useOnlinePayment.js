import { useCallback, useRef, useState } from 'react';
import api, { getErrorMessage } from '../api/client';

/**
 * Online payment flow: create a Razorpay order on the server, show Checkout, then ask the server to
 * verify the result. The membership is activated by the server only after verification.
 */
export function useOnlinePayment({ onDone, toast }) {
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const finishing = useRef(false);

  const start = useCallback(
    async ({ planId, paymentId }) => {
      setBusy(true);
      try {
        const { data } = await api.post('/payments/gateway/order', { planId, paymentId });
        finishing.current = false;
        setOrder(data.data);
      } catch (err) {
        toast.error(getErrorMessage(err));
        setBusy(false);
      }
    },
    [toast],
  );

  const handleResult = useCallback(
    async (result) => {
      if (finishing.current) return;
      finishing.current = true;
      setOrder(null);
      try {
        if (result.type === 'success') {
          const { data } = await api.post('/payments/gateway/verify', result.response);
          toast.success(data.message || 'Payment successful');
        } else if (result.type === 'failed' || result.type === 'error') {
          toast.error(result.message || 'Payment failed. You can try again.');
        }
      } catch (err) {
        toast.error(getErrorMessage(err, 'We could not confirm the payment yet. If money was deducted, it will be confirmed automatically shortly.'));
      } finally {
        setBusy(false);
        onDone?.();
      }
    },
    [onDone, toast],
  );

  return { order, busy, start, handleResult };
}
