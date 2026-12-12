import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { formatCurrency, formatDate } from '../../lib/format';
import { GiftIcon, UsersIcon } from '../../components/icons';
import { AppText, Badge, Button, Card, Chips, EmptyState, ErrorState, Loading, Screen, Segmented, Stat, StatGrid, TextField, Toggle } from '../../components/ui';
import { REFERRAL_STATUS } from '../../lib/referrals';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Waiting' },
  { value: 'earned', label: 'Ready' },
  { value: 'redeemed', label: 'Used' },
  { value: 'cancelled', label: 'Cancelled' },
];

/**
 * Refer & earn: the owner turns it on and picks the reward (bonus days or a discount). A student earns
 * it when the friend they brought pays for a first membership; it comes off their next renewal.
 */
export default function LibrarianReferrals() {
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState('');
  const { data: rows, body, loading, error, refresh, refreshing, refetch } = useFetch('/referrals', { status: status || undefined, limit: 50 }, { refetchOnFocus: true, cache: false });
  const mine = useFetch('/libraries/mine');
  const isOwner = mine.data?.isOwner !== false;
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (body?.settings && !form) setForm({ enabled: body.settings.enabled, rewardType: body.settings.rewardType, rewardValue: String(body.settings.rewardValue ?? '') });
  }, [body, form]);

  if (loading && !body) return <Loading />;
  if (error && !body) return <ErrorState message={error} onRetry={refresh} />;

  const counts = body.counts || {};

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put('/referrals/settings', { enabled: form.enabled, rewardType: form.rewardType, rewardValue: Number(form.rewardValue || 0) });
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (r) => {
    const ok = await confirm({ title: 'Cancel this referral?', message: `${r.referrer?.name} will not get ${r.reward?.text || 'a reward'} for ${r.friend?.name}.`, confirmLabel: 'Cancel referral', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.post(`/referrals/${r._id}/cancel`, {});
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} keyboard>
      <StatGrid>
        <Stat label="Waiting for payment" value={counts.pending || 0} icon={UsersIcon} tone="amber" />
        <Stat label="Rewards ready" value={counts.earned || 0} icon={GiftIcon} tone="green" />
        <Stat label="Rewards used" value={counts.redeemed || 0} tone="violet" />
        <Stat label="Cancelled" value={counts.cancelled || 0} tone="gray" />
      </StatGrid>

      {form ? (
        <Card title="Reward settings" subtitle={isOwner ? 'A student gets this when a friend they brought pays for a first membership. It is used on their next renewal.' : 'Set by the library owner.'}>
          <View style={styles.form}>
            <Toggle label="Run refer & earn" description="Shows the referral code to students and asks for a friend's code at signup." value={form.enabled} onValueChange={(v) => setForm((f) => ({ ...f, enabled: v }))} disabled={!isOwner} />
            <Segmented
              options={[
                { value: 'days', label: 'Bonus days' },
                { value: 'discount', label: 'Discount (Rs.)' },
              ]}
              value={form.rewardType}
              onChange={(v) => isOwner && setForm((f) => ({ ...f, rewardType: v }))}
            />
            <TextField
              label={form.rewardType === 'days' ? 'Bonus days per friend' : 'Discount per friend (Rs.)'}
              value={form.rewardValue}
              onChangeText={(v) => setForm((f) => ({ ...f, rewardValue: v.replace(/[^0-9.]/g, '') }))}
              keyboardType="numeric"
              editable={isOwner}
              maxLength={6}
            />
            {isOwner ? (
              <Button onPress={save} loading={saving}>
                Save
              </Button>
            ) : null}
          </View>
        </Card>
      ) : null}

      <Chips options={FILTERS.map((f) => ({ ...f, label: f.value ? `${f.label} (${counts[f.value] || 0})` : f.label }))} value={status} onChange={setStatus} />
      {rows?.length ? (
        rows.map((r) => (
          <Card key={r._id}>
            <View style={styles.row}>
              <View style={styles.flex}>
                <AppText variant="subheading">{r.friend?.name || '-'}</AppText>
                <AppText variant="small">
                  Referred by {r.referrer?.name || '-'}
                  {r.referrer?.memberNo ? ` (#${r.referrer.memberNo})` : ''}
                </AppText>
                <AppText variant="tiny">
                  Joined {formatDate(r.createdAt)}
                  {r.reward?.text ? ` · ${r.reward.text}` : ''}
                  {r.redeemedAt ? ` · used ${formatDate(r.redeemedAt)}` : ''}
                </AppText>
              </View>
              <Badge tone={REFERRAL_STATUS[r.status]?.tone}>{REFERRAL_STATUS[r.status]?.label || r.status}</Badge>
            </View>
            {['pending', 'earned'].includes(r.status) ? (
              <Button size="sm" variant="danger-outline" onPress={() => cancel(r)} style={styles.top}>
                Cancel referral
              </Button>
            ) : null}
          </Card>
        ))
      ) : (
        <EmptyState icon={GiftIcon} title="No referrals yet" message={body.settings?.enabled ? 'Students find their code under Refer & earn in the menu.' : 'Turn on refer & earn to start.'} />
      )}
      {!body.settings?.enabled && !isOwner ? <AppText variant="tiny">Only the library owner can turn this on.</AppText> : null}
      {body.settings?.enabled ? (
        <AppText variant="tiny">
          Now: {body.settings.rewardType === 'discount' ? `${formatCurrency(body.settings.rewardValue)} off` : `${body.settings.rewardValue} bonus days`} per friend. Rewards already earned keep their value if you change this.
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  flex: { flex: 1, gap: 2 },
  top: { marginTop: 10 },
});
