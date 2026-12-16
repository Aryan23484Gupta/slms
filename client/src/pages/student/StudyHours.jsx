import { useState } from 'react';
import { useFetch } from '../../hooks/useFetch.js';
import { ColumnChart } from '../../components/charts/Charts.jsx';
import { Card, ErrorState, PageHeader, StatCard } from '../../components/ui/index.js';
import { formatDayKey, formatHours } from '../../utils/format.js';
import AdSlot from '../../components/AdSlot.jsx';

const PERIODS = [
  { key: 'day', label: 'Daily (30 days)' },
  { key: 'week', label: 'Weekly (12 weeks)' },
  { key: 'month', label: 'Monthly (12 months)' },
];

const label = (period, key) =>
  period === 'month'
    ? new Date(`${key}-01T12:00:00Z`).toLocaleString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    : formatDayKey(key, { day: 'numeric', month: 'short', year: undefined });

export default function StudentStudyHours() {
  const [period, setPeriod] = useState('day');
  const { data: d, error, refetch } = useFetch('/me/study-hours', { period });
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  const s = d?.summary;
  return (
    <>
      <PageHeader title="Study hours" description="Time spent at the library, calculated from your check-ins and check-outs." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total in period" value={s ? formatHours(s.totalHours) : ''} loading={!s} tone="violet" />
        <StatCard label="Average per visit day" value={s ? formatHours(s.avgHoursPerDay) : ''} loading={!s} />
        <StatCard label="Best day" value={s?.bestDay ? formatHours(s.bestDay.hours) : '-'} loading={!s} hint={s?.bestDay ? formatDayKey(s.bestDay.date) : undefined} tone="green" />
        <StatCard label="Current streak" value={s ? `${s.streak} day${s.streak === 1 ? '' : 's'}` : ''} loading={!s} tone="amber" />
      </div>
      <Card
        title="Study hours"
        actions={
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {PERIODS.map((p) => (
              <button key={p.key} type="button" onClick={() => setPeriod(p.key)} className={`rounded-md px-2.5 py-1 text-xs font-medium ${period === p.key ? 'bg-white shadow-sm' : 'text-slate-600'}`} aria-pressed={period === p.key}>
                {p.label}
              </button>
            ))}
          </div>
        }
      >
        {d ? (
          <ColumnChart
            data={d.series.map((x) => ({ ...x, label: label(d.period, x.period), tooltipExtra: `${x.days} day(s) attended` }))}
            xKey="label"
            yKey="hours"
            seriesName="Study hours"
            allowDecimals
            valueFormatter={(v) => formatHours(v)}
            height={280}
          />
        ) : (
          <div className="h-72 animate-pulse rounded-lg bg-slate-100" />
        )}
      </Card>
      <AdSlot placement="student_study_hours" />
    </>
  );
}
