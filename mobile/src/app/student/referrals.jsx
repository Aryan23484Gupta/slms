import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import api, { getErrorMessage } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { colors, radius } from '../../theme';
import { WEB_URL } from '../../config';
import { formatCurrency, formatDate } from '../../lib/format';
import { REFERRAL_STATUS } from '../../lib/referrals';
import { GiftIcon, Share2Icon, UsersIcon } from '../../components/icons';
import { AppText, Badge, Banner, Button, Card, EmptyState, ErrorState, ListItem, Loading, Screen, Stat, StatGrid, TextField } from '../../components/ui';


function rewardSummary(a) {
  return [a.discount > 0 && `${formatCurrency(a.discount)} off`, a.bonusDays > 0 && `${a.bonusDays} bonus day${a.bonusDays === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
}

/** Student: share your referral code, see friends who joined with it and rewards waiting for you. */
export default function StudentReferrals() {
  const toast = useToast();
  const { data: d, loading, error, refresh, refreshing, setBody } = useFetch('/me/referrals', null, { refetchOnFocus: true, cache: false });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading && !d) return <Loading />;
  if (error && !d) return <ErrorState message={error} onRetry={refresh} />;

  const link = d.code && WEB_URL ? `${WEB_URL}/student/signup?library=${d.library._id}&ref=${d.code}` : '';
  const share = () => Share.share({ message: [d.shareText, link].filter(Boolean).join('\n') }).catch(() => {});

  const applyCode = async () => {
    if (!code.trim()) return;
    setBusy(true);
    try {
      const { data } = await api.post('/me/referrals/apply', { code: code.trim() });
      toast.success(data.message);
      setCode('');
      setBody(data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (!d.enabled && !d.referrals.length && !d.available.count) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        <EmptyState icon={GiftIcon} title="Refer & earn is not running" message="Your library has not started referral rewards yet." />
      </Screen>
    );
  }

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {d.available.count > 0 ? <Banner tone="success" title={`You have ${rewardSummary(d.available)} waiting`} message="It is applied to your next membership or renewal automatically." /> : null}
      {d.code && d.enabled ? (
        <Card title="Your referral code" subtitle={`Bring a friend to ${d.library.name}. When they pay for their first membership, you get ${d.reward.text} on your next renewal.`}>
          <View style={styles.codeBox}>
            <AppText variant="title" color={colors.primary} selectable style={styles.code}>
              {d.code}
            </AppText>
          </View>
          <Button icon={Share2Icon} onPress={share} style={styles.top}>
            Share with a friend
          </Button>
        </Card>
      ) : null}
      <StatGrid>
        <Stat label="Friends joined" value={d.stats.total} icon={UsersIcon} />
        <Stat label="Waiting for payment" value={d.stats.pending} tone="amber" />
        <Stat label="Rewards ready" value={d.stats.earned} tone="green" />
        <Stat label="Rewards used" value={d.stats.redeemed} tone="violet" />
      </StatGrid>
      <Card title="Friends you referred" flush={d.referrals.length > 0}>
        {d.referrals.length ? (
          d.referrals.map((r) => (
            <ListItem
              key={r._id}
              title={r.friend?.name}
              subtitle={`Joined ${formatDate(r.createdAt)}${r.reward?.text ? ` · ${r.reward.text}` : ''}`}
              right={<Badge tone={REFERRAL_STATUS[r.status]?.tone}>{REFERRAL_STATUS[r.status]?.label || r.status}</Badge>}
            />
          ))
        ) : (
          <AppText variant="small">No friends yet. Share your code; friends who join with it show up here.</AppText>
        )}
      </Card>
      {d.referredBy ? <AppText variant="small">You joined with {d.referredBy.name}'s referral code.</AppText> : null}
      {d.canAddCode ? (
        <Card title="Joined because of a friend?" subtitle="Add their code before you pay for your first membership, so they get their reward.">
          <View style={styles.form}>
            <TextField label="Friend's referral code" value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false} maxLength={20} />
            <Button onPress={applyCode} loading={busy} disabled={!code.trim()}>
              Add code
            </Button>
          </View>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  codeBox: { alignItems: 'center', paddingVertical: 14, borderRadius: radius.lg, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  code: { letterSpacing: 6 },
  top: { marginTop: 14 },
  form: { gap: 12 },
});
