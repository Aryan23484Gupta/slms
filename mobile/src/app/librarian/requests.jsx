import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { usePagedList } from '../../hooks/useFetch';
import { durationLabel, formatCurrency, formatDate, paymentDisplayStatus } from '../../lib/format';
import { colors } from '../../theme';
import { HourglassIcon } from '../../components/icons';
import { GroupedList } from '../../components/GroupedList';
import { ReasonSheet } from '../../components/ReasonSheet';
import { AppText, Avatar, Button, EmptyState, Page, StatusBadge } from '../../components/ui';

/**
 * Plans students chose in the app or on the website. Cash requests start when the payment is
 * confirmed; UPI requests when the UTR is verified. Declining needs a reason (sent to the student).
 */
export default function MembershipRequests() {
  const toast = useToast();
  const list = usePagedList('/memberships', { status: 'pending' });
  const [declining, setDeclining] = useState(null);

  const decline = async (reason) => {
    try {
      const { data } = await api.post(`/memberships/${declining._id}/cancel`, { reason });
      toast.success(data.message);
      list.setItems((items) => items.filter((m) => m._id !== declining._id));
      setDeclining(null);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Page>
      <GroupedList
        list={list}
        header={<AppText variant="small">Submitting a UTR never activates a plan on its own. Verify UPI payments, or confirm cash at the desk.</AppText>}
        renderRow={(m) => {
          const pay = m.payment;
          const status = paymentDisplayStatus(pay);
          const verifyUtr = pay?.method === 'upi' && pay?.verification?.status === 'submitted';
          return (
            <View>
              <Pressable onPress={() => router.push(`/librarian/student/${m.student?._id}`)} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <Avatar uri={m.student?.avatar} name={m.student?.name} size={40} />
                <View style={styles.flex}>
                  <AppText variant="subheading" numberOfLines={1}>
                    {m.student?.name}
                  </AppText>
                  <AppText variant="small">
                    {m.planSnapshot?.name} · {durationLabel(m.planSnapshot?.durationDays)} · {String(pay?.method || '').toUpperCase()}
                  </AppText>
                  <AppText variant="tiny">
                    Requested {formatDate(m.createdAt)}
                    {pay?.utr ? ` · UTR ${pay.utr}` : ''}
                  </AppText>
                </View>
                <View style={styles.right}>
                  <AppText variant="subheading">{formatCurrency(m.amount)}</AppText>
                  {pay ? <StatusBadge status={status} /> : null}
                </View>
              </Pressable>
              <View style={styles.actions}>
                {verifyUtr ? (
                  <Button size="sm" variant="success" onPress={() => router.push({ pathname: '/librarian/verification', params: { payment: pay._id } })}>
                    Verify UTR
                  </Button>
                ) : pay && pay.method !== 'online' ? (
                  <Button size="sm" variant="success" onPress={() => router.push({ pathname: '/librarian/payments', params: { student: m.student?._id, name: m.student?.name } })}>
                    Confirm payment
                  </Button>
                ) : null}
                <Button size="sm" variant="danger-outline" onPress={() => setDeclining(m)}>
                  Decline
                </Button>
              </View>
            </View>
          );
        }}
        empty={<EmptyState icon={HourglassIcon} title="No pending requests" message="Plans chosen by students appear here." />}
      />
      <ReasonSheet
        visible={Boolean(declining)}
        title="Decline this request?"
        message="Any payment details already submitted stay on record. Record a refund separately if money was received."
        label="Reason (sent to the student)"
        confirmLabel="Decline request"
        onConfirm={decline}
        onClose={() => setDeclining(null)}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.divider },
  right: { alignItems: 'flex-end', gap: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: colors.surface },
});
