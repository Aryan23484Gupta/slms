import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART, SEAT_ORDER, SEAT_STATES } from '../../utils/constants.js';

/*
 * Chart conventions (kept identical everywhere):
 * single series in the brand blue, columns <= 24px with 4px rounded tops, 2px lines,
 * solid hairline grid, axis text in muted ink, hover tooltip on every mark.
 */

const axisTick = { fill: CHART.muted, fontSize: 12 };

function ChartTooltip({ active, payload, label, valueFormatter, labelFormatter, seriesName }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-slate-800">{labelFormatter ? labelFormatter(label, row) : label}</p>
      <p className="flex items-center gap-2 text-slate-600">
        <span className="size-2 shrink-0 rounded-full" style={{ background: CHART.series }} aria-hidden />
        {seriesName}: <span className="font-semibold text-slate-900">{valueFormatter ? valueFormatter(payload[0].value) : payload[0].value}</span>
      </p>
      {row.tooltipExtra && <p className="mt-1 text-slate-500">{row.tooltipExtra}</p>}
    </div>
  );
}

export function ColumnChart({ data, xKey, yKey, seriesName, height = 240, valueFormatter, tickFormatter, labelFormatter, yTickFormatter, allowDecimals = false, ariaLabel }) {
  return (
    <div style={{ height }} role="img" aria-label={ariaLabel || seriesName}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={{ stroke: CHART.axis }} tickFormatter={tickFormatter} interval="preserveStartEnd" minTickGap={12} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={allowDecimals} tickFormatter={yTickFormatter} width={52} />
          <Tooltip
            cursor={{ fill: 'rgba(37, 99, 235, 0.06)' }}
            content={<ChartTooltip valueFormatter={valueFormatter} labelFormatter={labelFormatter} seriesName={seriesName} />}
          />
          <Bar dataKey={yKey} name={seriesName} fill={CHART.series} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendChart({ data, xKey, yKey, seriesName, height = 240, valueFormatter, tickFormatter, labelFormatter, yTickFormatter, ariaLabel, allowDecimals = true }) {
  return (
    <div style={{ height }} role="img" aria-label={ariaLabel || seriesName}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={{ stroke: CHART.axis }} tickFormatter={tickFormatter} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={yTickFormatter} allowDecimals={allowDecimals} width={52} />
          <Tooltip cursor={{ stroke: CHART.axis, strokeWidth: 1 }} content={<ChartTooltip valueFormatter={valueFormatter} labelFormatter={labelFormatter} seriesName={seriesName} />} />
          <Area
            type="monotone"
            dataKey={yKey}
            name={seriesName}
            stroke={CHART.series}
            strokeWidth={2}
            fill={CHART.series}
            fillOpacity={0.1}
            dot={false}
            activeDot={{ r: 5, stroke: '#ffffff', strokeWidth: 2, fill: CHART.series }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Tall segmented bar: one whole (all seats) split into seat states, with a legend and counts. */
export function SeatSegmentedBar({ summary }) {
  const total = summary?.total || 0;
  if (!total) return <p className="text-sm text-slate-500">No seats configured yet.</p>;
  const parts = SEAT_ORDER.map((key) => ({ key, ...SEAT_STATES[key], count: summary[key] || 0 })).filter((p) => p.count > 0);
  return (
    <div>
      <div className="flex h-7 w-full gap-0.5 overflow-hidden" role="img" aria-label={parts.map((p) => `${p.label} ${p.count} of ${total}`).join(', ')}>
        {parts.map((p) => {
          const pct = (p.count / total) * 100;
          return (
            <div
              key={p.key}
              title={`${p.label}: ${p.count} (${Math.round(pct)}%)`}
              className="flex h-full items-center rounded px-2 text-xs font-semibold"
              style={{ width: `${pct}%`, background: p.color, color: p.key === 'reserved' ? '#0b0b0b' : '#ffffff' }}
            >
              {pct >= 12 ? `${Math.round(pct)}%` : ''}
            </div>
          );
        })}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
        {SEAT_ORDER.map((key) => (
          <li key={key} className="flex items-center gap-2 text-slate-600">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: SEAT_STATES[key].color }} aria-hidden />
            {SEAT_STATES[key].label}
            <span className="tabular ml-auto font-medium text-slate-900">{summary[key] || 0}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
