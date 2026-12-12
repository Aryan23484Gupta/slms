import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import api, { getErrorMessage } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useDebounce, useFetch, usePagedList } from '../../hooks/useFetch';
import { downloadToCache } from '../../lib/files';
import { capitalize, durationLabel, formatCurrency, formatDateTime, paymentDisplayStatus } from '../../lib/format';
import { colors, radius } from '../../theme';
import { CheckIcon, ImageIcon, SearchIcon, ShieldCheckIcon, XIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { ReasonSheet } from '../../components/ReasonSheet';
import { AppText, Avatar, Banner, Button, EmptyState, KeyValue, Loading, Page, Segmented, Sheet, StatusBadge, TextField } from '../../components/ui';

const VIEWS = [
  { value: 'submitted', label: 'To verify' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

function Screenshot({ paymentId }) {
  const [state, setState] = useState({ uri: null, error: null, loading: true });
  useEffect(() => {
    let alive = true;
    downloadToCache(`/payments/${paymentId}/screenshot`, `utr-${paymentId}-${Date.now()}.img`)
      .then((uri) => alive && setState({ uri, error: null, loading: false }))
      .catch((err) => alive && setState({ uri: null, error: err.message, loading: false }));
    return () => {
      alive = false;
    };
  }, [paymentId]);
  if (state.loading) return <Loading label="Loading screenshot" />;
  if (state.error) return <Banner tone="warning" message={state.error} />;
  return <Image source={{ uri: state.uri }} style={styles.shot} resizeMode="contain" accessibilityLabel="Payment screenshot uploaded by the student" />;
}

/** Details of one UPI payment, with approve / reject. Approving activates the membership. */
function ReviewSheet({ paymentId, onClose, onDone }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: p, loading } = useFetch(paymentId ? `/payments/${paymentId}/verification` : null);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const v = p?.verification || {};
  const canReview = p && p.status === 'pending' && v.status === 'submitted';

  const approve = async () => {
    const ok = await confirm({
      title: 'Approve this payment?',
      message: `Only approve if ${formatCurrency(p.amount)} with UTR ${p.utr} has reached your account. The membership starts now and a receipt is issued.`,
      confirmLabel: 'Approve',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/payments/${paymentId}/approve`, {});
      toast.success(data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const reject = async (reason) => {
    try {
      const { data } = await api.post(`/payments/${paymentId}/reject`, { reason });
      toast.success(data.message);
      setRejecting(false);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Sheet
      visible={Boolean(paymentId)}
      onClose={onClose}
      title="Verify UPI payment"
      subtitle="Match the UTR and amount with your bank or UPI app"
      footer={
        canReview ? (
          <View style={styles.footer}>
            <Button variant="danger-outline" icon={XIcon} onPress={() => setRejecting(true)} disabled={busy} style={styles.flex}>
              Reject
            </Button>
            <Button variant="success" icon={CheckIcon} onPress={approve} loading={busy} style={styles.flex}>
              Approve
            </Button>
          </View>
        ) : null
      }
    >
      {loading || !p ? (
        <Loading />
      ) : (
        <>
          <Pressable style={styles.student} onPress={() => p.student?._id && router.push(`/librarian/student/${p.student._id}`)} accessibilityRole="link">
            <Avatar uri={p.student?.avatar} name={p.student?.name} size={44} />
            <View style={styles.flex}>
              <AppText variant="subheading">{p.student?.name}</AppText>
              <AppText variant="small">
                {p.student?.membershipId || `#${p.student?.memberNo}`} · {p.student?.mobile}
              </AppText>
            </View>
          </Pressable>
          <KeyValue
            items={[
              { label: 'UTR / reference', value: <AppText variant="heading" selectable>{p.utr || v.history?.at(-1)?.utr || '-'}</AppText> },
              { label: 'Amount submitted', value: formatCurrency(v.submittedAmount) },
              { label: 'Amount due', value: formatCurrency(p.amount) },
              { label: 'Submitted', value: v.submittedAt ? formatDateTime(v.submittedAt) : '-' },
              { label: 'Plan', value: p.membership ? `${p.membership.planSnapshot?.name} · ${durationLabel(p.membership.planSnapshot?.durationDays)}` : p.description || '-' },
              { label: 'Status', value: <StatusBadge status={paymentDisplayStatus(p)} /> },
              { label: 'Attempts', value: String(v.attempts || 0) },
              p.receiptNo ? { label: 'Receipt', value: p.receiptNo } : null,
            ]}
          />
          {v.submittedAmount !== undefined && Number(v.submittedAmount) !== Number(p.amount) ? <Banner tone="danger" message="The submitted amount does not match the amount due." /> : null}
          {v.status === 'rejected' ? <Banner tone="danger" title="Rejected" message={v.rejectionReason} /> : null}
          <AppText variant="label">Payment screenshot</AppText>
          {p.hasScreenshot ? <Screenshot paymentId={p._id} /> : <EmptyState icon={ImageIcon} title="No screenshot" message="The student did not attach one. Verify using the UTR." style={styles.compact} />}
          <AppText variant="label">History</AppText>
          {(v.history || []).map((h, i) => (
            <View key={`${h.at}-${i}`} style={styles.historyRow}>
              <AppText variant="subheading">
                {capitalize(h.action)}
                {h.utr ? <AppText variant="small"> · UTR {h.utr}</AppText> : null}
                {h.amount !== undefined ? <AppText variant="small"> · {formatCurrency(h.amount)}</AppText> : null}
              </AppText>
              <AppText variant="tiny">
                {formatDateTime(h.at)} · {h.by?.name || capitalize(h.byRole || '')}
                {h.reason ? ` · ${h.reason}` : ''}
              </AppText>
            </View>
          ))}
        </>
      )}
      <ReasonSheet
        visible={rejecting}
        title="Reject this payment?"
        message="The membership stays inactive. The student sees your reason and can submit the correct UTR again."
        label="Reason for rejection (shown to the student)"
        confirmLabel="Reject payment"
        onConfirm={reject}
        onClose={() => setRejecting(false)}
      />
    </Sheet>
  );
}

export default function PaymentVerification() {
  const params = useLocalSearchParams();
  // ?view=approved (dashboard "Approved / rejected" card) opens that list instead of "To verify".
  const [view, setView] = useState(() => (VIEWS.some((v) => v.value === params.view) ? params.view : 'submitted'));
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [reviewing, setReviewing] = useState(params.payment || null);
  const query = useMemo(() => ({ status: view, search: debounced.trim() || undefined }), [view, debounced]);
  const list = usePagedList('/payments/verifications', query);
  const summary = list.extra?.summary || {};

  return (
    <Page>
      <GroupedList
        list={list}
        header={
          <>
            <Segmented options={VIEWS} value={view} onChange={setView} />
            <TextField value={search} onChangeText={setSearch} placeholder="Search UTR, name or mobile" icon={SearchIcon} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search payments" />
            <AppText variant="small">
              {summary.submitted?.count || 0} to verify ({formatCurrency(summary.submitted?.amount)}) · {summary.awaiting_utr?.count || 0} awaiting UTR · {summary.rejected?.count || 0} rejected
            </AppText>
          </>
        }
        renderRow={(p) => (
          <Pressable onPress={() => setReviewing(p._id)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <Avatar uri={p.student?.avatar} name={p.student?.name} size={40} />
            <View style={styles.flex}>
              <AppText variant="subheading" numberOfLines={1}>
                {p.student?.name}
              </AppText>
              <AppText variant="small" numberOfLines={1}>
                {p.membership?.planSnapshot?.name || p.description || 'Payment'} · UTR {p.utr || p.verification?.history?.at(-1)?.utr || '-'}
              </AppText>
              <AppText variant="tiny">{p.verification?.submittedAt ? formatDateTime(p.verification.submittedAt) : formatDateTime(p.createdAt)}</AppText>
            </View>
            <View style={styles.right}>
              <AppText variant="subheading">{formatCurrency(p.verification?.submittedAmount ?? p.amount)}</AppText>
              <StatusBadge status={paymentDisplayStatus(p)} />
            </View>
          </Pressable>
        )}
        empty={<EmptyState icon={ShieldCheckIcon} title={view === 'submitted' ? 'Nothing to verify' : 'No payments here'} message={view === 'submitted' ? 'UPI payments appear here when students submit their UTR.' : undefined} />}
      />
      <ReviewSheet paymentId={reviewing} onClose={() => setReviewing(null)} onDone={list.refresh} />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  footer: { flexDirection: 'row', gap: 10 },
  compact: { paddingVertical: 12 },
  student: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shot: { width: '100%', height: 360, borderRadius: radius.lg, backgroundColor: colors.divider },
  historyRow: { gap: 2, borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  right: { alignItems: 'flex-end', gap: 6 },
});
