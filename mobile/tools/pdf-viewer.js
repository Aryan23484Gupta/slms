import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import * as pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';

// The worker runs on the page's own thread, so nothing has to be fetched.
globalThis.pdfjsWorker = pdfjsWorker;

const send = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
const root = document.getElementById('pages');
let chunks = [];

function toBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function show(b64) {
  const doc = await pdfjs.getDocument({ data: toBytes(b64), isEvalSupported: false, disableFontFace: false }).promise;
  const first = await doc.getPage(1);
  const base = first.getViewport({ scale: 1 });
  const width = root.clientWidth;
  // Sharp enough to stay readable when pinch-zoomed, without huge canvases.
  const scaleFor = (vp) => Math.min((width * Math.min(4, (window.devicePixelRatio || 1) * 1.6)) / vp.width, 2600 / Math.max(vp.width, vp.height));

  const state = new Map();
  const draw = async (el) => {
    const s = state.get(el);
    if (s.canvas || s.busy) return;
    s.busy = true;
    try {
      const page = await doc.getPage(s.n);
      const vp1 = page.getViewport({ scale: 1 });
      el.style.aspectRatio = `${vp1.width} / ${vp1.height}`;
      const viewport = page.getViewport({ scale: scaleFor(vp1) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (s.near) {
        el.replaceChildren(canvas);
        s.canvas = canvas;
      }
      page.cleanup();
    } finally {
      s.busy = false;
    }
  };
  // Long reports: only pages near the screen keep a canvas.
  const seen = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        const s = state.get(e.target);
        s.near = e.isIntersecting;
        if (s.near) draw(e.target).catch((err) => send({ type: 'error', message: String(err && err.message) }));
        else if (s.canvas) {
          s.canvas.width = 0;
          s.canvas = null;
          e.target.replaceChildren();
        }
      }),
    { rootMargin: '100% 0px' },
  );
  root.replaceChildren();
  for (let n = 1; n <= doc.numPages; n += 1) {
    const el = document.createElement('div');
    el.className = 'page';
    el.style.aspectRatio = `${base.width} / ${base.height}`;
    state.set(el, { n, canvas: null, busy: false, near: n === 1 });
    root.appendChild(el);
  }
  await draw(root.firstChild);
  root.childNodes.forEach((el) => seen.observe(el));
  send({ type: 'shown', pages: doc.numPages });
}

window.addPdfChunk = (part) => {
  chunks.push(part);
};
window.showPdf = () => {
  const b64 = chunks.join('');
  chunks = [];
  show(b64).catch((err) => send({ type: 'error', message: String((err && err.message) || err) }));
};
send({ type: 'ready' });
