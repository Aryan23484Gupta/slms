import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Keyboard } from 'lucide-react';
import { Alert, Button } from './ui/index.js';

const ELEMENT_ID = 'qr-reader';

/**
 * Camera QR scanner (html5-qrcode, loaded on demand) plus a text box for USB/Bluetooth
 * barcode scanners, which type the code and press Enter.
 */
export default function QrScanner({ onScan, busy = false }) {
  const scannerRef = useRef(null);
  const lastScan = useRef({ text: '', at: 0 });
  const onScanRef = useRef(onScan);
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState('');
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const stop = async () => {
    const scanner = scannerRef.current;
    try {
      if (scanner?.isScanning) await scanner.stop();
      scanner?.clear();
    } catch {
      /* already stopped */
    }
    setActive(false);
  };

  const start = async (id = cameraId) => {
    setError('');
    setStarting(true);
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
      if (scannerRef.current?.isScanning) await scannerRef.current.stop();
      scannerRef.current = new Html5Qrcode(ELEMENT_ID, { formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE], verbose: false });
      await scannerRef.current.start(
        id || { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (w, h) => {
            const size = Math.max(160, Math.floor(Math.min(w, h) * 0.7));
            return { width: size, height: size };
          },
        },
        (text) => {
          const now = Date.now();
          // Ignore the same code while it stays in front of the camera.
          if (text === lastScan.current.text && now - lastScan.current.at < 5000) return;
          lastScan.current = { text, at: now };
          onScanRef.current?.(text);
        },
        () => {},
      );
      setActive(true);
      Html5Qrcode.getCameras()
        .then((list) => setCameras(list || []))
        .catch(() => {});
    } catch (err) {
      const message = String(err?.message || err);
      setError(
        /permission|notallowed/i.test(message)
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : /secure|https/i.test(message)
            ? 'The camera needs a secure (https) connection.'
            : 'Could not start the camera. Check that no other app is using it, or use the code box below.',
      );
      setActive(false);
    } finally {
      setStarting(false);
    }
  };

  useEffect(
    () => () => {
      stop();
    },
    [],
  );

  const submitManual = (e) => {
    e.preventDefault();
    const text = manual.trim();
    if (!text) return;
    setManual('');
    onScanRef.current?.(text);
  };

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl bg-slate-900">
        <div id={ELEMENT_ID} className={`${active ? 'min-h-56' : 'h-0'} w-full`} />
        {!active && (
          <div className="flex h-56 flex-col items-center justify-center gap-3 text-center text-slate-300">
            <Camera className="size-8" />
            <p className="px-6 text-sm">Start the camera and hold the student&apos;s QR code in front of it.</p>
          </div>
        )}
        {busy && active && <div className="absolute inset-x-0 bottom-0 bg-slate-900/70 py-1.5 text-center text-xs text-white">Processing...</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {active ? (
          <Button variant="secondary" icon={CameraOff} onClick={stop}>
            Stop camera
          </Button>
        ) : (
          <Button icon={Camera} loading={starting} onClick={() => start()}>
            Start camera
          </Button>
        )}
        {cameras.length > 1 && (
          <select
            aria-label="Choose camera"
            className="control h-10 w-auto max-w-56"
            value={cameraId}
            onChange={(e) => {
              setCameraId(e.target.value);
              start(e.target.value);
            }}
          >
            <option value="">Back camera (default)</option>
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label || c.id}
              </option>
            ))}
          </select>
        )}
      </div>
      {error && <Alert tone="warning">{error}</Alert>}
      <form onSubmit={submitManual} className="flex gap-2">
        <div className="relative flex-1">
          <Keyboard className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="USB scanner or paste code"
            aria-label="QR code text"
            className="control pl-9"
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={!manual.trim() || busy}>
          Submit
        </Button>
      </form>
    </div>
  );
}
