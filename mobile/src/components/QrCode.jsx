import { useMemo } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { qrPath } from '../lib/qr';

export function QrCode({ value, size = 240, color = '#0f172a', background = '#ffffff', accessibilityLabel = 'Entry QR code' }) {
  const qr = useMemo(() => (value ? qrPath(value) : null), [value]);
  if (!qr) return null;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`} accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Rect x={0} y={0} width={qr.size} height={qr.size} fill={background} />
      <Path d={qr.d} fill={color} shapeRendering="crispEdges" />
    </Svg>
  );
}
