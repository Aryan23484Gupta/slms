import { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { chart, colors } from '../theme';
import { AppText } from './ui';

// SVG text defaults to a serif font in browsers; use the system UI font there.
const AXIS_FONT = Platform.OS === 'web' ? 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' : undefined;

/** Rounds a maximum up to 1, 2, 2.5 or 5 x 10^n so the gridlines land on round numbers. */
export function niceMax(value) {
  if (!(value > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= value);
  return step * power;
}

// Bar with 4px rounded data-end, square at the baseline.
function barPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

/**
 * Single-series column chart (the title outside the chart names the series, so no legend).
 * Tap a column to read its exact value. "View as list" gives a text alternative.
 */
export function BarChart({ data, height = 180, formatValue = (v) => String(v), formatTick = formatValue, formatLabel = (l) => l, formatFullLabel = formatLabel, summary, emptyText = 'No data yet' }) {
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState(null);
  const [asList, setAsList] = useState(false);

  const layout = useMemo(() => {
    const max = niceMax(Math.max(0, ...data.map((d) => d.value || 0)));
    const left = 34;
    const top = 8;
    const bottom = 22;
    const plotW = Math.max(0, width - left - 4);
    const plotH = height - top - bottom;
    const slot = data.length ? plotW / data.length : 0;
    const barW = Math.max(2, Math.min(24, slot - 2, slot * 0.7));
    const labelEvery = Math.max(1, Math.ceil(44 / Math.max(slot, 1)));
    return { max, left, top, bottom, plotW, plotH, slot, barW, labelEvery };
  }, [data, width, height]);

  const hasData = data.some((d) => d.value > 0);
  const current = selected !== null ? data[selected] : null;

  return (
    <View style={styles.wrap}>
      <View style={styles.readout} accessibilityLiveRegion="polite">
        <AppText variant="small" numberOfLines={1} style={styles.flex}>
          {current ? `${formatFullLabel(current.label)} · ` : summary || ''}
          {current ? (
            <AppText variant="small" weight="700" color={colors.ink}>
              {formatValue(current.value)}
            </AppText>
          ) : null}
        </AppText>
        <Pressable onPress={() => setAsList((v) => !v)} accessibilityRole="button" hitSlop={8}>
          <AppText variant="small" weight="600" color={colors.primary}>
            {asList ? 'View chart' : 'View as list'}
          </AppText>
        </Pressable>
      </View>

      {asList ? (
        <View>
          {data.map((d, i) => (
            <View key={`${d.label}-${i}`} style={[styles.listRow, i > 0 && styles.listBorder]}>
              <AppText variant="small" style={styles.flex}>
                {formatFullLabel(d.label)}
              </AppText>
              <AppText variant="small" weight="600" color={colors.ink}>
                {formatValue(d.value)}
              </AppText>
            </View>
          ))}
        </View>
      ) : (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }} accessibilityRole="image" accessibilityLabel={summary}>
          {width > 0 ? (
            <Svg width={width} height={height}>
              {[0, 0.5, 1].map((f) => {
                const y = layout.top + layout.plotH * (1 - f);
                return (
                  <G key={f}>
                    <Line x1={layout.left} x2={width} y1={y} y2={y} stroke={f === 0 ? chart.axis : chart.grid} strokeWidth={1} />
                    <SvgText x={layout.left - 6} y={y + 4} fontSize={10} fontFamily={AXIS_FONT} fill={chart.muted} textAnchor="end">
                      {formatTick(layout.max * f)}
                    </SvgText>
                  </G>
                );
              })}
              {data.map((d, i) => {
                const h = layout.max ? (Math.max(0, d.value || 0) / layout.max) * layout.plotH : 0;
                const x = layout.left + i * layout.slot + (layout.slot - layout.barW) / 2;
                const y = layout.top + layout.plotH - h;
                const dim = selected !== null && selected !== i;
                return (
                  <G key={`${d.label}-${i}`}>
                    {h > 0 ? <Path d={barPath(x, y, layout.barW, h)} fill={chart.series} opacity={dim ? 0.35 : 1} /> : null}
                    {i % layout.labelEvery === 0 || i === selected ? (
                      <SvgText x={layout.left + i * layout.slot + layout.slot / 2} y={height - 6} fontSize={10} fontFamily={AXIS_FONT} fill={i === selected ? chart.ink : chart.muted} textAnchor="middle">
                        {formatLabel(d.label)}
                      </SvgText>
                    ) : null}
                    {/* Full-height tap target, wider than the bar itself. */}
                    <Rect x={layout.left + i * layout.slot} y={layout.top} width={layout.slot} height={layout.plotH} fill="transparent" onPress={() => setSelected(i === selected ? null : i)} />
                  </G>
                );
              })}
            </Svg>
          ) : null}
          {!hasData ? (
            <View style={styles.emptyOverlay} pointerEvents="none">
              <AppText variant="small">{emptyText}</AppText>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  flex: { flex: 1 },
  readout: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 20 },
  listRow: { flexDirection: 'row', paddingVertical: 8, gap: 12 },
  listBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
  emptyOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
