import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import api, { getErrorMessage, getFieldErrors } from '../../api/client';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { useFetch } from '../../hooks/useFetch';
import { formatCurrency, formatDayKey, todayKey } from '../../lib/format';
import { EXPENSE_CATEGORIES, categoryLabel, methodLabel } from '../../lib/transactions';
import { colors, radius } from '../../theme';
import { ChevronLeftIcon, ChevronRightIcon, PencilIcon, PlusIcon, ReceiptIcon, Trash2Icon, TrendingDownIcon, TrendingUpIcon, WalletIcon } from '../../components/icons';
import { AppText, Button, Card, Chips, EmptyState, ErrorState, IconButton, ListItem, Loading, Screen, Segmented, SelectField, Sheet, Stat, StatGrid, TextField } from '../../components/ui';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];
const FILTERS = [{ value: '', label: 'All' }, ...EXPENSE_CATEGORIES];

/** "-₹8,500" rather than "₹-8,500". */
const money = (n) => (Number(n) < 0 ? `-${formatCurrency(Math.abs(n))}` : formatCurrency(n));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const pad = (n) => String(n).padStart(2, '0');
const thisMonth = () => todayKey().slice(0, 7);
function shiftMonth(ym, by) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}
const monthTitle = (ym) => formatDayKey(`${ym}-01`, { month: 'long', year: 'numeric' });

function ExpenseSheet({ visible, editing, month, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() =>
    editing
      ? { category: editing.category, amount: String(editing.amount), date: editing.date, method: editing.method || '', note: editing.note || '' }
      : { category: 'rent', amount: '', date: month === thisMonth() ? todayKey() : `${month}-01`, method: 'cash', note: '' },
  );
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const quickDays = [
    { value: todayKey(), label: 'Today' },
    { value: todayKey(-1), label: 'Yesterday' },
    { value: `${(form.date || todayKey()).slice(0, 7)}-01`, label: '1st of month' },
  ].filter((d, i, all) => all.findIndex((x) => x.value === d.value) === i);

  const save = async () => {
    const next = {};
    const amount = Number(String(form.amount).replace(/,/g, ''));
    if (!(amount >= 1)) next.amount = 'Enter an amount of at least ₹1';
    if (!DAY.test(form.date.trim())) next.date = 'Enter the date as YYYY-MM-DD';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    const payload = { category: form.category, amount, date: form.date.trim(), note: form.note.trim(), ...(form.method ? { method: form.method } : {}) };
    try {
      const { data } = editing ? await api.put(`/expenses/${editing._id}`, payload) : await api.post('/expenses', payload);
      toast.success(data.message);
      onSaved(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? 'Edit expense' : 'Add expense'}
      subtitle="Money spent on running the library."
      footer={
        <Button onPress={save} loading={saving}>
          {editing ? 'Save' : 'Add expense'}
        </Button>
      }
    >
      <SelectField label="Category" required value={form.category} options={EXPENSE_CATEGORIES} onChange={set('category')} error={errors.category} title="Category" />
      <TextField label="Amount (₹)" required value={form.amount} onChangeText={set('amount')} error={errors.amount} keyboardType="decimal-pad" placeholder="e.g. 8000" />
      <View>
        <TextField label="Date paid" required value={form.date} onChangeText={set('date')} error={errors.date} placeholder="YYYY-MM-DD" autoCapitalize="none" autoCorrect={false} maxLength={10} />
        <Chips options={quickDays} value={form.date} onChange={set('date')} style={styles.quickDays} />
      </View>
      <View style={styles.paidBy}>
        <AppText variant="label">Paid by</AppText>
        <Segmented options={METHODS} value={form.method} onChange={set('method')} />
      </View>
      <TextField label="Note" value={form.note} onChangeText={set('note')} error={errors.note} placeholder="Optional, e.g. December rent" maxLength={300} multiline />
    </Sheet>
  );
}

/** Expenses (rent, electricity, salaries...) and monthly profit = money received - expenses. */
export default function ExpensesScreen() {
  const toast = useToast();
  const confirm = useConfirm();
  const [month, setMonth] = useState(thisMonth());
  const [category, setCategory] = useState('');
  const [sheet, setSheet] = useState(null); // { editing } while open

  const summary = useFetch('/expenses/summary', { month, months: 6 }, { refetchOnFocus: true });
  const list = useFetch('/expenses', { month, category: category || undefined, limit: 200 }, { refetchOnFocus: true });
  const s = summary.data;
  const items = list.data || [];
  const maxCategory = useMemo(() => Math.max(1, ...(s?.byCategory || []).map((c) => c.amount)), [s]);
  const atLatest = month >= thisMonth();
  const profit = s?.profit ?? 0;
  // Only the library owner can add, edit or delete expenses (the server enforces it too).
  const canEdit = Boolean(s?.canEdit ?? list.body?.canEdit);

  const reload = () => {
    summary.refetch();
    list.refetch();
  };
  const refresh = () => {
    summary.refresh?.();
    list.refresh?.();
  };

  const remove = async (x) => {
    const ok = await confirm({ title: 'Delete expense?', message: `${categoryLabel(x.category)} · ${formatCurrency(x.amount)} on ${formatDayKey(x.date)}`, confirmLabel: 'Delete', tone: 'danger' });
    if (!ok) return;
    try {
      const { data } = await api.delete(`/expenses/${x._id}`);
      toast.success(data.message);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Screen onRefresh={refresh} refreshing={Boolean(summary.refreshing || list.refreshing)}>
      <View style={styles.monthRow}>
        <IconButton icon={ChevronLeftIcon} onPress={() => setMonth((m) => shiftMonth(m, -1))} accessibilityLabel="Previous month" />
        <AppText variant="heading" align="center" style={styles.flex}>
          {monthTitle(month)}
        </AppText>
        <IconButton icon={ChevronRightIcon} onPress={() => setMonth((m) => shiftMonth(m, 1))} disabled={atLatest} accessibilityLabel="Next month" />
      </View>

      {summary.error && !s ? <ErrorState message={summary.error} onRetry={reload} /> : null}

      <StatGrid>
        <Stat
          label="Revenue"
          icon={WalletIcon}
          tone="green"
          value={s ? money(s.revenue) : '-'}
          hint={s?.isCurrentMonth ? 'So far this month' : undefined}
          onPress={() => router.push('/librarian/revenue')}
        />
        <Stat label="Expenses" icon={ReceiptIcon} tone="amber" value={s ? money(s.expenses) : '-'} />
        <Stat
          label={profit < 0 ? 'Loss' : 'Profit'}
          icon={profit < 0 ? TrendingDownIcon : TrendingUpIcon}
          tone={profit < 0 ? 'red' : 'green'}
          value={s ? money(profit) : '-'}
          hint={s?.margin != null ? `${s.margin}% of revenue` : s ? 'No revenue this month' : undefined}
        />
      </StatGrid>

      {canEdit ? (
        <Button icon={PlusIcon} onPress={() => setSheet({ editing: null })}>
          Add expense
        </Button>
      ) : s ? (
        <AppText variant="small" align="center">
          Only the library owner can add or change expenses.
        </AppText>
      ) : null}

      <Card
        title="Expenses this month"
        subtitle={list.body?.totals ? `${list.body.totals.count} item${list.body.totals.count === 1 ? '' : 's'} · ${formatCurrency(list.body.totals.amount)}` : undefined}
        flush
      >
        <Chips options={FILTERS} value={category} onChange={setCategory} style={styles.filters} />
        {list.error && !list.data ? (
          <ErrorState message={list.error} onRetry={list.refetch} />
        ) : list.loading && !list.data ? (
          <Loading style={styles.loading} />
        ) : items.length ? (
          items.map((x) => (
            <ListItem
              key={x._id}
              style={styles.divided}
              title={categoryLabel(x.category)}
              subtitle={`${formatDayKey(x.date)}${x.method ? ` · ${methodLabel(x.method)}` : ''}${x.note ? ` · ${x.note}` : ''}`}
              chevron={false}
              right={
                <View style={styles.rowRight}>
                  <AppText variant="subheading" color={colors.ink}>
                    {formatCurrency(x.amount)}
                  </AppText>
                  {canEdit ? (
                    <>
                      <IconButton icon={PencilIcon} size={18} color={colors.muted} onPress={() => setSheet({ editing: x })} accessibilityLabel={`Edit ${categoryLabel(x.category)} expense`} />
                      <IconButton icon={Trash2Icon} size={18} color={colors.muted} onPress={() => remove(x)} accessibilityLabel={`Delete ${categoryLabel(x.category)} expense`} />
                    </>
                  ) : null}
                </View>
              }
            />
          ))
        ) : (
          <EmptyState
            title={category ? 'No expenses in this category' : 'No expenses logged for this month'}
            message="Add rent, electricity bills, staff salaries and other costs to see your real profit."
            style={styles.compact}
          />
        )}
      </Card>

      <Card title="Where the money went">
        {s?.byCategory?.length ? (
          <View style={styles.bars}>
            {s.byCategory.map((c) => (
              <View key={c.category}>
                <View style={styles.barLabel}>
                  <AppText variant="small" color={colors.text}>
                    {categoryLabel(c.category)}
                  </AppText>
                  <AppText variant="small" weight="600" color={colors.ink}>
                    {formatCurrency(c.amount)}
                  </AppText>
                </View>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${Math.max(2, (c.amount / maxCategory) * 100)}%` }]} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <AppText variant="small">{s ? 'Nothing spent this month yet.' : 'Loading...'}</AppText>
        )}
      </Card>

      <Card title="Last 6 months" subtitle="Tap a month to open it" flush>
        <View style={[styles.tableRow, styles.tableHead]}>
          <AppText variant="tiny" weight="600" style={styles.colMonth}>
            MONTH
          </AppText>
          <AppText variant="tiny" weight="600" align="right" style={styles.col}>
            REVENUE
          </AppText>
          <AppText variant="tiny" weight="600" align="right" style={styles.col}>
            EXPENSES
          </AppText>
          <AppText variant="tiny" weight="600" align="right" style={styles.col}>
            PROFIT
          </AppText>
        </View>
        {(s?.trend || []).map((t) => (
          <ListItem
            key={t.month}
            onPress={() => setMonth(t.month)}
            chevron={false}
            accessibilityLabel={`${t.label}: revenue ${formatCurrency(t.revenue)}, expenses ${formatCurrency(t.expenses)}, profit ${money(t.profit)}`}
            style={[styles.divided, styles.tableItem, t.month === month && styles.selected]}
            title={
              <View style={styles.tableRowInner}>
                <AppText variant="small" color={colors.ink} weight={t.month === month ? '700' : '500'} style={styles.colMonth} numberOfLines={1}>
                  {t.label}
                </AppText>
                <AppText variant="small" align="right" style={styles.col} numberOfLines={1} adjustsFontSizeToFit>
                  {formatCurrency(t.revenue)}
                </AppText>
                <AppText variant="small" align="right" style={styles.col} numberOfLines={1} adjustsFontSizeToFit>
                  {formatCurrency(t.expenses)}
                </AppText>
                <AppText variant="small" weight="600" align="right" color={t.profit < 0 ? colors.dangerText : colors.successText} style={styles.col} numberOfLines={1} adjustsFontSizeToFit>
                  {money(t.profit)}
                </AppText>
              </View>
            }
          />
        ))}
      </Card>
      <AppText variant="tiny" align="center">
        Revenue is money received after refunds, the same as on the dashboard.
      </AppText>

      {sheet ? (
        <ExpenseSheet
          key={sheet.editing?._id || 'new'}
          visible
          editing={sheet.editing}
          month={month}
          onClose={() => setSheet(null)}
          onSaved={(saved) => {
            setSheet(null);
            const savedMonth = saved?.date?.slice(0, 7);
            if (savedMonth && savedMonth !== month) setMonth(savedMonth);
            else reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  monthRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filters: { paddingBottom: 8 },
  paidBy: { gap: 6 },
  quickDays: { marginTop: 8 },
  divided: { borderTopWidth: 1, borderTopColor: colors.divider },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  loading: { height: 120 },
  compact: { paddingVertical: 16 },
  bars: { gap: 12 },
  barLabel: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4, gap: 8 },
  barTrack: { height: 8, borderRadius: radius.pill, backgroundColor: colors.divider, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.primary },
  tableHead: { paddingHorizontal: 16, paddingVertical: 8 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tableRowInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tableItem: { paddingVertical: 10 },
  selected: { backgroundColor: colors.primarySoft },
  colMonth: { flex: 1.1 },
  col: { flex: 1 },
});
