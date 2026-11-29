import { Download, Printer, RefreshCw } from 'lucide-react';
import { Button, Skeleton } from './ui/index.js';

function printQr({ qr, name, memberNo, libraryName }) {
  const win = window.open('', '_blank', 'width=420,height=560');
  if (!win) return;
  const doc = win.document;
  doc.title = `QR - ${name}`;
  doc.body.style.cssText = 'font-family:system-ui,Segoe UI,Arial,sans-serif;text-align:center;padding:24px;color:#0f172a';
  const heading = doc.createElement('h2');
  heading.textContent = libraryName || 'Smart Library';
  heading.style.margin = '0 0 4px';
  const img = doc.createElement('img');
  img.src = qr;
  img.alt = 'Student QR code';
  img.style.cssText = 'width:280px;height:280px;margin:12px auto;display:block';
  const who = doc.createElement('p');
  who.textContent = `${name} - Member no. ${memberNo}`;
  who.style.fontWeight = '600';
  const note = doc.createElement('p');
  note.textContent = 'Show this code at the entrance for check-in and check-out.';
  note.style.cssText = 'font-size:12px;color:#64748b';
  doc.body.append(heading, img, who, note);
  img.onload = () => {
    win.focus();
    win.print();
  };
}

/** Displays a student's entry QR code with download / print (and regenerate for librarians). */
export default function QrCodeCard({ data, loading, onRegenerate, regenerating }) {
  if (loading || !data) {
    return (
      <div className="flex flex-col items-center gap-3">
        <Skeleton className="size-48" />
        <Skeleton className="h-4 w-32" />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center text-center">
      <img src={data.qr} alt={`QR code for ${data.name}`} className="size-52 rounded-lg border border-slate-200 bg-white p-2" />
      <p className="mt-3 text-sm font-semibold text-slate-900">{data.name}</p>
      <p className="text-xs text-slate-500">Member no. {data.memberNo}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Button as="a" href={data.qr} download={`qr-${data.memberNo}.png`} variant="secondary" size="sm" icon={Download}>
          Download
        </Button>
        <Button variant="secondary" size="sm" icon={Printer} onClick={() => printQr(data)}>
          Print
        </Button>
        {onRegenerate && (
          <Button variant="ghost" size="sm" icon={RefreshCw} loading={regenerating} onClick={onRegenerate}>
            New code
          </Button>
        )}
      </div>
    </div>
  );
}
