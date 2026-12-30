let worker, seq = 0;
const jobs = new Map();
function start() {
  worker = new Worker(new URL('./ocr-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    const j = jobs.get(data.id); if (!j) return;
    if (data.step) return j.step(data.step);
    jobs.delete(data.id);
    data.error ? j.reject(new Error(data.error)) : j.resolve(data.ok);
  };
  worker.onerror = e => { jobs.forEach(j => j.reject(new Error(e.message || '글자 인식을 시작하지 못했습니다'))); jobs.clear(); worker = null; };
}
export function readImage(blob, step = () => {}) {
  if (!worker) start();
  return new Promise((resolve, reject) => { const id = ++seq; jobs.set(id, { resolve, reject, step }); worker.postMessage({ id, blob }); });
}
// 원본을 Firestore 문서 1개(1MB 미만)에 들어가도록 줄인다
export async function shrink(blob, limit = 650000) {
  const bmp = await createImageBitmap(blob);
  let max = 1800, q = 0.85, data;
  for (let i = 0; i < 9; i++) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    data = c.toDataURL('image/jpeg', q);
    if (data.length < limit) break;
    max *= 0.8; q = Math.max(0.6, q - 0.07);
  }
  bmp.close();
  if (data.length > 1000000) throw new Error('이미지가 너무 큽니다');
  return data;
}
