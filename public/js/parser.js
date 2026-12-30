// 안내문 텍스트 → 일정 후보. 화면과 무관한 순수 함수만 둔다.
const WD = '일월화수목금토';
const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
export const diffDays = (a, b) => Math.round((toDate(a) - toDate(b)) / 864e5);

const FIXES = [
  [/마이매[쏠쑬쓸폴플]/g, '마이매쓸'], [/홈매[쏠쑬쓸폴플]로지/g, '홈매쓸로지'], [/파일[렀렇렁]/g, '파일럿'],
  [/워크[샴샾삽]/g, '워크샵'], [/희의/g, '회의'], [/Mathol?o+[gq]y/g, 'Mathology'],
  [/^O(?=\.\s*\S)/, '0'],
];
export function fixText(line, extra = []) {
  line = line.replace(/(?<![가-힣])[가-힣](?: [가-힣]){2,}(?![가-힣])/g, m => m.replace(/ /g, ''));
  line = line.replace(/([(\[{])\s*([일월화수목금토])\s*([)\]}])/g, '($2)');
  for (const [a, b] of FIXES) line = line.replace(a, b);
  for (const { from, to } of extra) if (from) line = line.split(from).join(to);
  return line;
}
export function fixUrl(u) {
  return u.replace(/\s/g, '')
    .replace(/^h.{0,2}t?ps[:.;]*\/*(?=\w)/i, 'https://').replace(/^http[:.;]+\/*(?=\w)/i, 'http://')
    .replace(/^(https?:\/\/)([^/]*)/i, (_, p, h) => p + h
      .replace(/[gq]oo[gq]le/gi, 'google').replace(/pa[gq]es\.dev/i, 'pages.dev').replace(/^qw\./i, 'gw.'))
    .replace(/([?#&])q[il]d=/g, '$1gid=')
    .replace(/[),.;'"\]]+$/, '');
}
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"'가-힣]+/gi;
export function findLinks(text) {
  const seen = new Set(), out = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    for (const m of line.matchAll(URL_RE)) {
      let url = m[0].replace(/[),.;\]]+$/, '');
      if (/^www\./i.test(url)) url = 'https://' + url;
      if (seen.has(url)) continue;
      seen.add(url);
      let label = line.slice(0, m.index);
      if (!clean(label)) label = lines.slice(0, i).reverse().find(l => l.trim()) || '';
      label = clean(label).replace(/\s*[:：]\s*$/, '');
      out.push({ url, label: label.length <= 24 ? label : '' });
    }
  });
  return out;
}
const clean = s => s.replace(/^[\s\-–—•·ㆍ.,:*©®■□▪▶▼▷◆◇○●※✓✔️📌🔗📅🗓]+/u, '').trim();
const cleanTitle = s => clean(s).replace(/^\[|\]$/g, '').replace(/^\d+[.)]\s*/, '')
  .replace(/\s*(관련\s*)?(안내|공지|안내드립니다|요청드립니다)\s*$/, '').replace(/\s*완료\s*$/, '').trim();

const valid = (y, m, d) => { const t = new Date(y, m - 1, d); return t.getMonth() === m - 1 && t.getDate() === d; };
// 연도가 없으면 요일이 맞는 가장 가까운 해를 고른다
export function resolveDate(y, m, d, wd, base) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y) {
    if (y < 100) y += 2000;
    if (!valid(y, m, d)) return null;
    const date = `${y}-${pad(m)}-${pad(d)}`;
    return { date, warn: wd && WD[toDate(date).getDay()] !== wd ? '요일이 날짜와 맞지 않습니다' : '' };
  }
  const by = toDate(base).getFullYear();
  const c = [by - 1, by, by + 1].filter(v => valid(v, m, d)).map(v => `${v}-${pad(m)}-${pad(d)}`);
  if (!c.length) return null;
  const near = arr => arr.sort((a, b) => cost(a) - cost(b))[0];
  const cost = s => { const n = diffDays(s, base); return n >= 0 ? n : -n * 2; };
  const match = wd ? c.filter(s => WD[toDate(s).getDay()] === wd && diffDays(s, base) > -150 && diffDays(s, base) < 300) : [];
  if (match.length) return { date: near(match), warn: '' };
  return { date: near(c), warn: wd ? '요일이 날짜와 맞지 않습니다' : '' };
}
const WDAY = '(?:\\s*\\(\\s*([일월화수목금토])(?:요일)?\\s*\\))?';
const DATES = [
  new RegExp('(?<!\\d)(\\d{4}|\\d{2})\\s*[-.\\/]\\s*(\\d{1,2})\\s*[-.\\/]\\s*(\\d{1,2})(?!\\d)\\.?' + WDAY, 'g'),
  new RegExp('(?:(?<!\\d)(\\d{4}|\\d{2})\\s*년\\s*)?(?<!\\d)(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일' + WDAY, 'g'),
  new RegExp('()(?<![\\d/.])(\\d{1,2})\\s*\\/\\s*(\\d{1,2})(?![\\d/])' + WDAY, 'g'),
  /()(?<![\d.])(\d{1,2})\.(\d{1,2})\.?\s*\(\s*([일월화수목금토])(?:요일)?\s*\)/g,
];
export function findDates(line, base) {
  let s = line.replace(URL_RE, m => ' '.repeat(m.length));
  const out = [];
  for (const re of DATES) for (const m of s.matchAll(re)) {
    const r = resolveDate(+m[1] || 0, +m[2], +m[3], m[4], base);
    if (!r) continue;
    out.push({ ...r, at: m.index, to: m.index + m[0].length });
    s = s.slice(0, m.index) + '\u0000'.repeat(m[0].length) + s.slice(m.index + m[0].length);
  }
  out.sort((a, b) => a.at - b.at);
  // 기간: "1/3 ~ 1/5", "1월 3일 ~ 5일"
  for (let i = 0; i < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (b && /^\s*[~∼～–-]\s*$/.test(line.slice(a.to, b.at)) && b.date >= a.date) { a.end = b.date; a.to = b.to; out.splice(i + 1, 1); continue; }
    const m = line.slice(a.to).match(/^\s*[~∼～–-]\s*(\d{1,2})\s*일(?:\s*\([일월화수목금토]\))?/);
    if (m) { const [y, mo] = a.date.split('-').map(Number); if (valid(y, mo, +m[1]) && +m[1] >= +a.date.slice(8)) { a.end = `${a.date.slice(0, 8)}${pad(+m[1])}`; a.to += m[0].length; } }
  }
  return out;
}
const TIME = '(오전|오후|낮|저녁|밤)?\\s*(\\d{1,2})\\s*(?::\\s*(\\d{2})|시(?!간|트|작)\\s*(?:(\\d{1,2})\\s*분|(반))?)';
export function findTime(s) {
  s = s.replace(URL_RE, ' ');
  const m = s.match(new RegExp(TIME));
  if (!m) return null;
  const conv = (m, prevPm) => {
    let h = +m[2]; const mi = +(m[3] || m[4] || (m[5] ? 30 : 0));
    if (h > 24 || mi > 59) return null;
    if (/오후|저녁|밤|낮/.test(m[1] || '')) { if (h < 12) h += 12; }
    else if (/오전/.test(m[1] || '')) { if (h === 12) h = 0; }
    else if (!m[3] && h >= 1 && h <= 7 || prevPm && h < 12) h += 12;
    return `${pad(h % 24)}:${pad(mi)}`;
  };
  const time = conv(m); if (!time) return null;
  const e = s.slice(m.index + m[0].length).match(new RegExp('^\\s*[~∼～–-]\\s*' + TIME));
  return { time, endTime: e ? conv(e, time >= '12:00') || '' : '' };
}
const DUE = /기한|마감|제출|회신|까지|입력|완료/;
const GREET = /^(안녕|감사|원장님|수고|내일 뵙)/;
const SENT = /(니다|세요|바랍니다|드립니다|시면|하고|하여|며|고)[.!,]?$/;
const field = (lines, re) => { for (const l of lines) { const m = clean(l).match(re); if (m) return m[1].trim(); } return ''; };

export function mainTitle(lines) {
  const b = lines.find(l => /^\s*\[.{2,}\]?\s*$/.test(l));
  if (b) return { raw: b.trim(), title: cleanTitle(b), bracket: true };
  const i = lines.findIndex(l => /^(일\s*시|일\s*정|날\s*짜)\s*[:：]/.test(clean(l)));
  if (i > 0) { const p = lines.slice(0, i).reverse().find(l => clean(l).length > 1 && !SENT.test(l.trim())); if (p) return { raw: p, title: cleanTitle(p) }; }
  const n = lines.find(l => /^\s*\d+[.)]\s*\D/.test(l) && !findDates(l, '2026-01-01').length);
  if (n) return { raw: n, title: cleanTitle(n) };
  const f = lines.find(l => clean(l).length > 3 && !GREET.test(clean(l)) && !URL_RE.test(l));
  URL_RE.lastIndex = 0;
  return { raw: f || '', title: cleanTitle(f || '').slice(0, 40) };
}

export function parseNotice(text, base) {
  const lines = text.split('\n');
  const main = mainTitle(lines);
  const place = field(lines, /^(?:장\s*소|방\s*식)\s*[:：]\s*(.+)$/);
  const supplies = field(lines, /^준비물\s*[:：]\s*(.+)$/);
  const items = [];
  const add = it => {
    const same = items.find(x => x.start === it.start && (x.end || '') === (it.end || ''));
    if (same && !(same.own && it.own)) {
      if (it.own) { same.title = it.title; same.own = true; }
      if (it.type === 'due' && !same.own) same.type = 'due';
      same.time ||= it.time; same.endTime ||= it.endTime; same.place ||= it.place;
      return;
    }
    items.push(it);
  };
  lines.forEach((line, i) => {
    const prev = lines.slice(Math.max(0, i - 3), i).reverse().find(l => l.trim()) || '';
    const next = lines.slice(i + 1).find(l => l.trim()) || '';
    findDates(line, base).forEach((d, k, all) => {
      const before = line.slice(k ? all[k - 1].to : 0, d.at), after = line.slice(d.to, all[k + 1]?.at);
      const it = { title: main.title, start: d.date, end: d.end || '', warn: d.warn, time: '', endTime: '', place: '', type: 'event' };
      const t = findTime(after) || (/^시\s*간\s*[:：]/.test(clean(next)) ? findTime(next) : null);
      if (t) Object.assign(it, t);
      const inTitle = line.trim() === main.raw.trim() && main.bracket;
      if (inTitle) {
        // 제목 속 날짜는 행사일: "[11/5 에듀토크 사전 체크리스트 안내]"
        it.title = cleanTitle(line.replace(line.slice(d.at, d.to), '')).replace(/\s*사전.*$/, '') || main.title;
        it.own = true;
      } else {
        const m = after.match(/^\s*[:：]\s*(.{2,})$/);
        const label = clean(before).replace(/\s*[:：~]\s*$/, '');
        const head = label || (SENT.test(prev.trim()) ? '' : prev);
        if (m && !/^\s*(오전|오후|\d)/.test(m[1])) {
          it.own = true; it.title = cleanTitle(m[1]);
          if (/제출|마감|회신|완료|기한/.test(m[1])) it.type = 'due';
        } else if (/[~∼～]\s*$/.test(before) || /^\s*(까지|限)/.test(after) || (DUE.test(head) && !/일\s*시/.test(head))) it.type = 'due';
        if (it.type === 'event') it.place = place;
      }
      add(it);
    });
  });
  // 제목에 든 날짜는 본 일정 제목에서 뺀다
  for (const it of items) if (!it.own) { for (const d of findDates(it.title, base).reverse()) it.title = (it.title.slice(0, d.at) + it.title.slice(d.to)).trim(); }

  // "내일 … 12월 16일" → 받은 날은 12월 15일. "금일 중 … 완료"는 그날이 마감이다.
  let received = base;
  const first = items.find(x => x.type === 'event');
  if (first && lines.slice(0, 6).some(l => /^\s*내일\s/.test(l)) ) received = addDays(first.start, -1);
  lines.forEach((l, i) => {
    if (!/(금일|오늘)\s*(중(?![요간앙])|까지|내(?=\s|로))/.test(l)) return;
    const head = lines.slice(0, i).reverse().find(p => p.trim() && clean(p).length <= 20 && !SENT.test(p.trim()) && !GREET.test(clean(p)) && !/^[^:：]{1,8}[:：]/.test(clean(p)));
    const around = lines.slice(Math.max(0, i - 1), i + 2).join('');
    const act = around.match(/(?:금일|오늘)\s*(?:중|까지|내로?)\s*(.{2,20}?)[을를]/)?.[1];
    const title = [main.title, act || (head && cleanTitle(head))].filter((v, n, a) => v && a.indexOf(v) === n).join(' - ');
    items.push({ title, start: received, end: '', time: '', endTime: '', place: '', type: 'due', own: true, warn: '"금일"로 적힌 마감입니다. 받은 날짜를 확인하세요' });
  });
  items.sort((a, b) => a.start.localeCompare(b.start));
  return { title: main.title, supplies, links: findLinks(text), items: items.map(({ own, ...x }) => x) };
}

// 인식된 줄 → 본문 텍스트 + 확인이 필요한 링크 목록
export function linesToText(lines, extra) {
  const unsure = [];
  const ls = lines.filter(l => l.url || /[\p{L}\p{N}]/u.test(l.text)).map(l => {
    if (!l.url) return fixText(l.text, extra);
    const i = l.text.search(/\S+$/), url = fixUrl(l.text.slice(i));
    if (!l.sure) unsure.push(url);
    return (fixText(l.text.slice(0, i), extra) + url).trim();
  });
  // 끝에 남는 읽음 숫자·버튼 조각 제거
  while (ls.length > 1 && ls.at(-1).trim().length <= 1) ls.pop();
  if (ls.length) ls[ls.length - 1] = ls.at(-1).replace(/([.!])\s+\S$/, '$1');
  // 카카오톡 보낸 사람 이름은 제목 앞의 한 줄
  return { text: ls.join('\n'), unsure };
}
const grams = s => { s = s.replace(/[\s\W_]/gu, m => /[가-힣]/.test(m) ? m : ''); const r = new Set(); for (let i = 0; i < s.length - 1; i++) r.add(s.slice(i, i + 2)); return r; };
export function similar(a, b) {
  const x = grams(a), y = grams(b); if (!x.size || !y.size) return 0;
  let n = 0; x.forEach(g => y.has(g) && n++);
  return n / Math.min(x.size, y.size);
}
