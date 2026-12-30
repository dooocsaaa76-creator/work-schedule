// 이미지 글자 인식 작업자. 이미지는 이 브라우저 밖으로 나가지 않는다.
// 수정 후: README의 "글자 인식 작업자 다시 묶기" 참고 (결과물: public/js/ocr-worker.js)
import { PaddleOcrService } from 'ppu-paddle-ocr/web';

const BASE = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/b703cc4d45acb2fd6efa0f1de1abc2c6d2938730';
const DET = `${BASE}/detection/PP-OCRv5_mobile_det_infer.onnx`;
const KO = `${BASE}/recognition/multi/korean/v5`;
const CACHE = 'ocr-models-v1';

async function load(url) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return hit.arrayBuffer(); } catch { /* 저장 불가 환경 */ }
  const res = await fetch(url);
  if (!res.ok) throw new Error('인식 모델을 내려받지 못했습니다 (' + res.status + ')');
  if (cache) await cache.put(url, res.clone()).catch(() => {});
  return res.arrayBuffer();
}
async function make(rec, dict) {
  const [detection, recognition, charactersDictionary] = await Promise.all([load(DET), load(rec), load(dict)]);
  const s = new PaddleOcrService({ model: { detection, recognition, charactersDictionary }, session: { executionProviders: ['wasm'] } });
  await s.initialize();
  return s;
}
let ko, en;
const getKo = () => (ko ||= make(`${KO}/korean_PP-OCRv5_mobile_rec_infer.onnx`, `${KO}/ppocrv5_korean_dict.txt`).catch(e => { ko = null; throw e; }));
const getEn = () => (en ||= make(`${BASE}/recognition/multi/en/v5/en_PP-OCRv5_mobile_rec_infer.ort`, `${BASE}/recognition/multi/en/v5/ppocrv5_en_dict.txt`).catch(e => { en = null; throw e; }));

// 빨간 글씨는 놓치기 쉬워 검게 바꾸고(전체를 바꾸면 글자가 굵어져 띄어쓰기가 사라진다), 어두운 화면은 반전
function draw(bmp, rect, scale, pad) {
  const [x, y, w, h] = rect;
  const c = new OffscreenCanvas(Math.round(w * scale) + pad * 2, Math.round(h * scale) + pad * 2);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, x, y, w, h, pad, pad, Math.round(w * scale), Math.round(h * scale));
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
  const dark = sum / (d.length / 4) / 3 < 100;
  for (let i = 0; i < d.length; i += 4) {
    if (dark) { d[i] = 255 - d[i]; d[i + 1] = 255 - d[i + 1]; d[i + 2] = 255 - d[i + 2]; }
    else if (d[i] - d[i + 1] > 60 && d[i] - d[i + 2] > 60) d[i] = d[i + 1] = d[i + 2] = Math.min(d[i + 1], d[i + 2]);
  }
  g.putImageData(im, 0, 0);
  return c;
}
const isUrlStart = t => /(h\s*t\s*t\s*p|www\.|:\s*\/\/)/i.test(t);
const isUrlRest = t => /^[\w\-./?=&#%~+:]{2,}$/.test(t.replace(/\s/g, '')) && !/^\d{1,2}$/.test(t.trim());

async function recognize(blob, step) {
  const bmp = await createImageBitmap(blob);
  step('model');
  const service = await getKo();
  step('read');
  const long = Math.max(bmp.width, bmp.height);
  const scale = long < 1100 ? 2 : long > 2400 ? 2400 / long : 1;
  const r = await service.recognize(draw(bmp, [0, 0, bmp.width, bmp.height], scale, 0), { noCache: true });
  const lines = r.lines.map(items => {
    const x = Math.min(...items.map(i => i.box.x)), y = Math.min(...items.map(i => i.box.y));
    const x2 = Math.max(...items.map(i => i.box.x + i.box.width)), y2 = Math.max(...items.map(i => i.box.y + i.box.height));
    return { text: items.map(i => i.text).join(' ').trim(), x: x / scale, y: y / scale, w: (x2 - x) / scale, h: (y2 - y) / scale };
  }).filter(l => l.text);

  const right = Math.max(0, ...lines.map(l => l.x + l.w));
  const out = [];
  let linkFail = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!isUrlStart(l.text)) { out.push(l); continue; }
    const group = [l];
    while (i + 1 < lines.length && group.at(-1).x + group.at(-1).w > right * 0.8 && isUrlRest(lines[i + 1].text) && !isUrlStart(lines[i + 1].text)) group.push(lines[++i]);
    step('link');
    const parts = [];
    let sure = true;
    for (const [k, g] of group.entries()) {
      const p = 4, rect = [Math.max(0, g.x - p), Math.max(0, g.y - p), Math.min(bmp.width, g.w + p * 2), g.h + p * 2];
      const reads = [];
      try {
        const e = await getEn();
        const base = g.h < 28 ? 1 : 18 / g.h; // 글자 높이를 비슷하게 맞춘다
        for (const s of [base, base * 2]) {
          const t = (await e.recognize(draw(bmp, rect, s, 20), { noCache: true })).text.replace(/\s/g, '');
          if (t) reads.push(k ? t : (t.match(/(h?t?tps?[:.]*\/\/|www\.).*/i)?.[0] ?? ''));
        }
      } catch { linkFail = true; }
      const good = reads.filter(Boolean);
      const own = g.text.replace(/\s/g, '');
      const native = k ? own : (own.match(/(h.?t?.?tps?[:.]*\/*|www\.).*/i)?.[0] ?? own);
      if (good.length < 2 || good[0] !== good[1]) sure = false;
      parts.push(good.sort((a, b) => b.length - a.length)[0] && (good.find(t => t.length >= Math.max(...good.map(v => v.length)) - 1)) || native);
    }
    const head = l.text.match(/^(.*?)(?=h\s*t\s*t\s*p|www\.|\S*:\s*\/\/)/i)?.[1] ?? '';
    out.push({ ...l, text: (head + ' ' + parts.join('')).trim(), url: true, sure });
  }
  bmp.close();
  return { lines: out, linkFail };
}
let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  chain = chain.then(async () => {
    try { self.postMessage({ id: data.id, ok: await recognize(data.blob, step => self.postMessage({ id: data.id, step })) }); }
    catch (e) { self.postMessage({ id: data.id, error: String(e?.message || e) }); }
  });
};
