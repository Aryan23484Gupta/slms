import api from './api.js';

let scriptPromise = null;

function loadCheckout() {
  scriptPromise ??= new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.body.appendChild(script);
  });
  return scriptPromise;
}

/**
 * Opens Razorpay Checkout for a plan (or retries an existing pending online payment).
 * Card/UPI details are entered in Razorpay's window - never in this app. The server verifies
 * the signature and the payment before activating the membership.
 */
export async function payOnline({ planId, paymentId }) {
  const { data } = await api.post('/payments/gateway/order', { planId, paymentId });
  const order = data.data;
  const Razorpay = await loadCheckout();
  return new Promise((resolve, reject) => {
    const checkout = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: order.name,
      description: order.description,
      prefill: order.prefill,
      theme: { color: '#2563EB' },
      handler: async (response) => {
        try {
          const verified = await api.post('/payments/gateway/verify', response);
          resolve(verified.data);
        } catch (err) {
          reject(err);
        }
      },
      modal: { ondismiss: () => reject(Object.assign(new Error('Payment window closed'), { dismissed: true })) },
    });
    checkout.on('payment.failed', (resp) => reject(new Error(resp.error?.description || 'Payment failed')));
    checkout.open();
  });
}
