import { create } from 'qrcode/lib/core/qrcode.js';

/**
 * Builds an SVG path for a QR code (dark modules merged into horizontal runs).
 * Drawing it on the phone means the entry code still shows when the library has no signal.
 */
export function qrPath(value, { quietZone = 4, errorCorrectionLevel = 'M' } = {}) {
  const { modules } = create(String(value), { errorCorrectionLevel });
  const n = modules.size;
  let d = '';
  for (let y = 0; y < n; y += 1) {
    let x = 0;
    while (x < n) {
      if (!modules.data[y * n + x]) {
        x += 1;
        continue;
      }
      const start = x;
      while (x < n && modules.data[y * n + x]) x += 1;
      d += `M${start + quietZone} ${y + quietZone}h${x - start}v1h-${x - start}z`;
    }
  }
  return { d, size: n + quietZone * 2, modules: n };
}
