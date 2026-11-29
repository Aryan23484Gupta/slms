// Razorpay Checkout inside a WebView. Card/UPI details are typed into Razorpay's own page, never
// into this app; the server verifies the signature and the payment before activating anything.
// Not yet tested against a live Razorpay account (needs keys); see mobile/README.md.
import { useMemo } from 'react';
import { Linking, Modal, Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { XIcon } from './icons';
import { AppText, IconButton } from './ui';

// JSON inside <script>: escape "<" so values like "</script>" cannot break out of the tag.
const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

function checkoutHtml(options) {
  return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://checkout.razorpay.com/v1/checkout.js"></script></head>
<body style="margin:0;background:#f8fafc;font-family:-apple-system,Roboto,sans-serif">
<p style="text-align:center;margin-top:40vh;color:#64748b">Opening secure payment…</p>
<script>
  var send = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  try {
    var options = ${safeJson(options)};
    options.handler = function (response) { send({ type: 'success', response: response }); };
    options.modal = { ondismiss: function () { send({ type: 'dismissed' }); }, confirm_close: true };
    var checkout = new Razorpay(options);
    checkout.on('payment.failed', function (r) { send({ type: 'failed', message: r && r.error && r.error.description }); });
    checkout.open();
  } catch (e) {
    send({ type: 'error', message: 'Could not load the payment window. Check your connection and try again.' });
  }
</script></body></html>`;
}

/**
 * order: the response of POST /payments/gateway/order.
 * onResult({ type: 'success', response } | { type: 'dismissed' } | { type: 'failed' | 'error', message })
 */
export function RazorpayCheckout({ order, onResult }) {
  const insets = useSafeAreaInsets();
  const html = useMemo(
    () =>
      order
        ? checkoutHtml({
            key: order.keyId,
            order_id: order.orderId,
            amount: order.amount,
            currency: order.currency,
            name: order.name,
            description: order.description,
            prefill: order.prefill,
            theme: { color: colors.primary },
          })
        : '',
    [order],
  );

  if (!order) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={() => onResult({ type: 'dismissed' })}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <AppText variant="heading" style={styles.flex}>
          Secure payment
        </AppText>
        <IconButton icon={XIcon} onPress={() => onResult({ type: 'dismissed' })} accessibilityLabel="Cancel payment" />
      </View>
      {Platform.OS === 'web' ? (
        <View style={styles.center}>
          <AppText align="center">Online payment is available in the Android and iOS app.</AppText>
        </View>
      ) : (
        <WebView
          source={{ html, baseUrl: 'https://checkout.razorpay.com' }}
          originWhitelist={['*']}
          javaScriptEnabled
          setSupportMultipleWindows={false}
          onMessage={(event) => {
            try {
              onResult(JSON.parse(event.nativeEvent.data));
            } catch {
              /* ignore unrelated messages */
            }
          }}
          // UPI apps open through intents (upi://, tez://, phonepe://...): hand those to the OS.
          onShouldStartLoadWithRequest={(request) => {
            if (/^(https?:|about:|data:)/i.test(request.url)) return true;
            Linking.openURL(request.url).catch(() => onResult({ type: 'failed', message: 'No app found to complete this payment.' }));
            return false;
          }}
          style={styles.flex}
        />
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 8, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
