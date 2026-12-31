import { openStore, demo } from './store.js';
import { readImage, shrink } from './ocr.js';
import { watchAcademy, ACADEMY_URL } from './academy.js';
import { parseNotice, linesToText, findLinks, iso, toDate, addDays, diffDays, similar } from './parser.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WD = '일월화수목금토', TYPES = { due: '마감', event: '행사·회의', etc: '기타' };
const today = () => iso(new Date());
const nice = s => { const d = toDate(s); return `${d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '년 '}${d.getMonth() + 1}월 ${d.getDate()}일(${WD[d.getDay()]})`; };
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const linkify = t => { let out = '', at = 0; for (const m of t.matchAll(/https?:\/\/[^\s<>"'가-힣]+/g)) { const raw = m[0].replace(/[),.;\]]+$/, ''), u = safeUrl(raw); out += esc(t.slice(at, m.index)) + (u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(raw)}</a>` : esc(raw)); at = m.index + raw.length; } return out + esc(t.slice(at)); };
const last = e => e.end || e.start;
const isLate = e => !e.acad && !e.done && e.start && last(e) < today();
const dday = e => { if (!e.start) return '미정'; const t = today(); if (e.start <= t && last(e) >= t) return '오늘'; const n = diffDays(e.start > t ? e.start : last(e), t); return n > 0 ? `D-${n}` : `${-n}일 지남`; };
const time = e => e.time ? e.time + (e.endTime ? `~${e.endTime}` : '') : '';
const byDate = (a, b) => (a.start || '9').localeCompare(b.start || '9') || (a.time || '').localeCompare(b.time || '') || a.title.localeCompare(b.title);

const S = { user: null, events: [], settings: { fixes: [] }, view: 'month', month: today().slice(0, 7), day: today(), q: '', show: 'open', sync: '', loaded: false, acad: [], acadOn: localStorage.getItem('show-academy') !== '0', acadErr: false };
let store, stops = [];

function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>되돌리기</button>' : ''}`; t.className = 'on'; try { t.hidePopover(); t.showPopover(); } catch { /* 구형 브라우저 */ }
  if (undo) $('button', t).onclick = () => { t.className = ''; undo(); };
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = ''; try { t.hidePopover(); } catch { /* 이미 닫힘 */ } }, undo ? 7000 : 3500);
}
// 오프라인이면 commit이 연결될 때까지 끝나지 않으므로 기다리지 않는다(화면은 즉시 반영됨)
const save = ops => store.commit(ops).catch(e => { console.error(e); toast('저장하지 못했습니다: ' + (e.code || e.message)); });
const patch = (id, d) => S.events.some(e => e.id === id) && save([['merge', 'events', id, { ...d, updatedAt: Date.now() }]]);

/* ---------- 시작·로그인 ---------- */
(async () => {
  try { store = await openStore(); } catch (e) { $('#app').innerHTML = `<div class="login"><h1>업무 일정</h1><p>시작하지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요.</p><small>${esc(e.message)}</small></div>`; return; }
  let denied = false;
  store.onUser(u => {
    // 주인이 아닌 계정은 바로 로그아웃시킨다(자료는 firestore.rules 가 따로 막는다)
    if (u && !store.allowed(u)) { denied = true; store.signOut(); return; }
    stops.forEach(f => f()); stops = []; S.user = u; S.events = []; S.acad = []; S.acadErr = false; S.loaded = false;
    if (!u) { login(denied ? '이 계정은 사용할 수 없습니다. 개인 전용 페이지입니다.' : ''); denied = false; return; }
    shell();
    const bad = e => { console.error(e); S.sync = '저장소에 연결하지 못했습니다'; sync(); };
    stops.push(store.watch('events', (list, m) => { S.events = list; S.loaded = true; S.sync = m.pending ? '저장 중…' : m.cached && !navigator.onLine ? '오프라인: 연결되면 저장됩니다' : ''; draw(); }, bad),
      store.watch('settings', l => { S.settings = { fixes: [], ...l.find(x => x.id === 'main') }; }, bad),
      watchAcademy(l => { S.acad = l; S.acadErr = false; draw(); }, e => { console.error(e); S.acadErr = true; draw(); }));
  });
})();
function login(msg = '') {
  const kakao = /KAKAOTALK/i.test(navigator.userAgent);
  $('#app').innerHTML = `<div class="login"><img src="icon.svg" alt="" width="64" height="64"><h1>업무 일정</h1><p>안내 이미지를 올리면 날짜와 할 일을 정리합니다.</p>
  ${kakao ? `<p class="warn">카카오톡 안에서는 구글 로그인이 막혀 있습니다.</p><a class="btn primary" href="kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}">기본 브라우저로 열기</a>` : '<button class="btn primary" id="in">구글 계정으로 로그인</button>'}<p class="warn" id="lerr">${esc(msg)}</p></div>`;
  if (!kakao) $('#in').onclick = () => store.signIn().catch(e => { if (!/popup-closed|cancelled/.test(e.code)) $('#lerr').textContent = e.code === 'auth/popup-blocked' ? '팝업이 차단되었습니다. 이 사이트의 팝업을 허용해 주세요.' : '로그인하지 못했습니다 (' + (e.code || e.message) + ')'; });
}

/* ---------- 기본 화면 ---------- */
function shell() {
  $('#app').innerHTML = `
  <header class="top">
    <h1>업무 일정</h1>
    <nav class="tabs" aria-label="보기"><button data-view="month">달력</button><button data-view="list">목록</button></nav>
    <input id="q" type="search" placeholder="제목·내용 검색" aria-label="검색">
    <div class="acts"><button class="btn primary" id="up">이미지로 등록</button><button class="btn" id="new">직접 입력</button><button class="btn icon" id="menu" aria-label="설정과 백업" title="설정과 백업">⋯</button></div>
  </header>
  <p id="sync" role="status"></p>
  <main><section id="main"></section><aside id="side"></aside></main>
  <input type="file" id="file" accept="image/*" multiple hidden>`;
  $$('[data-view]').forEach(b => b.onclick = () => { S.view = b.dataset.view; draw(); });
  $('#q').oninput = e => { S.q = e.target.value.trim(); draw(); };
  $('#up').onclick = openCapture; $('#new').onclick = () => openEdit(null, S.day); $('#menu').onclick = openMenu;
  bindSwipe($('#main'));
  $('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  draw();
}
function sync() { const el = $('#sync'); if (el) { el.textContent = S.sync; el.hidden = !S.sync; } }
const live = () => S.events.filter(e => !e.deletedAt);
const shown = () => S.acadOn ? [...live(), ...S.acad] : live(); // 내 일정 + 학원행사(읽기 전용)
const match = e => !S.q || [e.title, e.kind, e.staff, e.grades, e.content, e.memo, e.place, ...(e.links || []).map(l => l.url)].join(' ').toLowerCase().includes(S.q.toLowerCase());

function draw() {
  if (!$('#main')) return;
  sync();
  $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === (S.q ? 'list' : S.view)));
  S.q || S.view === 'list' ? drawList() : drawMonth();
  drawSide();
  $$('[data-open]').forEach(b => b.onclick = ev => { ev.stopPropagation(); openDetail(b.dataset.open); });
  $$('[data-check]').forEach(b => b.onclick = ev => { ev.stopPropagation(); toggle(b.dataset.check); });
}
function toggle(id) {
  const e = S.events.find(x => x.id === id); if (!e) return;
  const done = !e.done; patch(id, { done, doneAt: done ? Date.now() : null });
  toast(done ? '완료로 표시했습니다' : '다시 할 일로 돌렸습니다', () => patch(id, { done: !done, doneAt: e.doneAt || null }));
}
const row = (e, withDate = true) => e.acad ? `<div class="row acad" style="--k:${e.color}"><i class="dot"></i><button class="body" data-open="${esc(e.id)}"><b>${esc(e.title)}</b><small>${[withDate && nice(e.start) + (e.end ? ' ~ ' + nice(e.end) : ''), time(e), e.place, e.grades].filter(Boolean).map(esc).join(' · ')}</small></button><span class="tag">${esc(e.kind)}</span></div>` : `<div class="row t-${esc(e.type)} ${e.star ? 'imp' : ''} ${e.done ? 'done' : ''} ${isLate(e) ? 'late' : ''}">
  <button class="chk" data-check="${esc(e.id)}" role="checkbox" aria-checked="${!!e.done}" aria-label="${esc(e.title)} 완료"></button>
  <button class="body" data-open="${esc(e.id)}"><b>${e.star ? '<i class="star" title="중요">★</i>' : ''}${esc(e.title)}</b><small>${[withDate && e.start && nice(e.start) + (e.end ? ' ~ ' + nice(e.end) : ''), time(e), e.place, e.links?.length && '링크 ' + e.links.length].filter(Boolean).map(esc).join(' · ')}</small></button>
  <span class="tag">${TYPES[e.type] || '기타'}</span>${e.done ? '' : `<span class="dd">${dday(e)}</span>`}</div>`;

function moveMonth(n) {
  const [y, m] = S.month.split('-').map(Number);
  S.month = iso(new Date(y, m - 1 + n, 1)).slice(0, 7); draw();
  $('.grid')?.classList.add(n > 0 ? 'from-right' : 'from-left');
}
// 손가락으로 옆으로 밀면 달을 넘긴다. 위아래 스크롤, 두 손가락 확대, 짧은 흔들림은 무시한다
function bindSwipe(el) {
  let p = null;
  el.addEventListener('touchstart', e => {
    const ok = e.touches.length === 1 && S.view === 'month' && !S.q && e.target.closest('.grid,.wk,.mhead') && (window.visualViewport?.scale || 1) < 1.05;
    p = ok ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  el.addEventListener('touchcancel', () => { p = null; });
  el.addEventListener('touchend', e => {
    if (!p) return;
    const dx = e.changedTouches[0].clientX - p.x, dy = e.changedTouches[0].clientY - p.y, quick = Date.now() - p.t < 900; p = null;
    if (!quick || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (e.cancelable) e.preventDefault(); // 민 자리의 날짜가 눌리지 않게
    moveMonth(dx < 0 ? 1 : -1);
  }, { passive: false });
}
function drawMonth() {
  const [y, m] = S.month.split('-').map(Number), first = new Date(y, m - 1, 1), from = addDays(iso(first), -first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(y, m, 0).getDate()) / 7), list = shown().filter(e => e.start).sort(byDate);
  let cells = '';
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(from, i), ev = list.filter(e => e.start <= d && last(e) >= d).sort((a, b) => !!a.done - !!b.done || !!b.star - !!a.star || !!a.acad - !!b.acad || byDate(a, b));
    cells += `<div class="cell ${d.slice(0, 7) !== S.month ? 'out' : ''} ${d === today() ? 'today' : ''} ${d === S.day ? 'sel' : ''}" data-day="${d}">
      <button class="num w${i % 7}" aria-label="${nice(d)}, 일정 ${ev.length}건" ${d === S.day ? 'aria-current="date"' : ''}>${+d.slice(8)}</button>
      <div class="chips">${ev.slice(0, 4).map(e => e.acad ? `<button class="chip acad" style="--k:${e.color}" data-open="${esc(e.id)}" title="학원행사: ${esc(e.title)}">${e.time && e.start === d ? `<em>${e.time}</em> ` : ''}${esc(e.title)}</button>` : `<button class="chip t-${esc(e.type)} ${e.star ? 'imp' : ''} ${e.done ? 'done' : ''} ${isLate(e) ? 'late' : ''}" draggable="true" data-id="${esc(e.id)}" data-open="${esc(e.id)}" title="${e.star ? '중요: ' : ''}${esc(e.title)}">${e.star ? '<i class="star">★</i>' : ''}${e.time && e.start === d ? `<em>${e.time}</em> ` : ''}${esc(e.title)}</button>`).join('')}${ev.length > 4 ? `<span class="more">외 ${ev.length - 4}건</span>` : ''}</div></div>`;
  }
  $('#main').innerHTML = `<div class="mhead"><button class="btn icon" data-mv="-1" aria-label="이전 달">‹</button><h2>${y}년 ${m}월</h2><button class="btn icon" data-mv="1" aria-label="다음 달">›</button><button class="btn" id="now">오늘</button>
    <span class="key"><i class="t-due"></i>마감 <i class="t-event"></i>행사·회의 <i class="t-etc"></i>기타 <i class="imp"></i>★ 중요</span><label class="inline atg"><input type="checkbox" id="aon" ${S.acadOn ? 'checked' : ''}> 학원행사${S.acadErr ? ' <span class="warn">(불러오지 못함)</span>' : ''}</label></div>
    <div class="wk">${[...WD].map((w, i) => `<span class="w${i}">${w}</span>`).join('')}</div><div class="grid">${cells}</div>`;
  $('#aon').onchange = e => { S.acadOn = e.target.checked; localStorage.setItem('show-academy', S.acadOn ? '1' : '0'); draw(); };
  $$('[data-mv]').forEach(b => b.onclick = () => moveMonth(+b.dataset.mv));
  $('#now').onclick = () => { S.day = today(); S.month = S.day.slice(0, 7); draw(); };
  $$('.cell').forEach(c => {
    c.onclick = () => { S.day = c.dataset.day; draw(); };
    c.ondblclick = () => openEdit(null, c.dataset.day);
    c.ondragover = e => { e.preventDefault(); c.classList.add('drop'); };
    c.ondragleave = () => c.classList.remove('drop');
    c.ondrop = ev => {
      if ([...ev.dataTransfer.files].length) return; // 이미지 파일은 화면 전체 처리로
      ev.preventDefault(); ev.stopPropagation(); c.classList.remove('drop');
      const e = S.events.find(x => x.id === ev.dataTransfer.getData('text/x-event')); if (!e) return;
      const n = diffDays(c.dataset.day, ev.dataTransfer.getData('text/x-day')); if (!n) return;
      const old = { start: e.start, end: e.end || '' };
      patch(e.id, { start: addDays(e.start, n), end: e.end ? addDays(e.end, n) : '' });
      toast(`${nice(addDays(e.start, n))}로 옮겼습니다`, () => patch(e.id, old));
    };
  });
  $$('.chip[draggable]').forEach(c => c.ondragstart = e => { e.dataTransfer.setData('text/x-event', c.dataset.id); e.dataTransfer.setData('text/x-day', c.closest('.cell').dataset.day); });
}
function drawList() {
  const t = today(), wk = addDays(t, 7), all = shown().filter(match).filter(e => !e.acad || S.q || last(e) >= t).sort(byDate);
  const open = all.filter(e => !e.done), show = S.q ? 'all' : S.show;
  const g = [['날짜 미정', open.filter(e => !e.start)], ['지난 일정, 완료 확인 필요', open.filter(isLate)], ['오늘', open.filter(e => e.start && e.start <= t && last(e) >= t)],
    ['지난 학원행사', open.filter(e => e.acad && last(e) < t)], ['7일 안', open.filter(e => e.start > t && e.start <= wk)], ['그 이후', open.filter(e => e.start > wk)]];
  const done = all.filter(e => e.done).reverse();
  const groups = show === 'done' ? [['완료', done]] : show === 'all' ? [...g, ['완료', done]] : g;
  const html = groups.filter(x => x[1].length).map(([n, l]) => `<h3>${n} <span>${l.length}</span></h3>${l.map(e => row(e)).join('')}`).join('');
  $('#main').innerHTML = `<div class="mhead"><h2>${S.q ? `"${esc(S.q)}" 검색` : '목록'}</h2>${S.q ? '' : `<div class="tabs">${[['open', '할 일'], ['done', '완료'], ['all', '전체']].map(([k, n]) => `<button data-show="${k}" aria-pressed="${S.show === k}">${n}</button>`).join('')}</div>`}</div>
    <div class="list">${html || `<p class="empty">${S.q ? '검색 결과가 없습니다.' : '표시할 일정이 없습니다.'}</p>`}</div>`;
  $$('[data-show]').forEach(b => b.onclick = () => { S.show = b.dataset.show; draw(); });
}
function drawSide() {
  const list = live(), t = today(), open = list.filter(e => !e.done);
  const late = open.filter(isLate).sort(byDate), un = open.filter(e => !e.start);
  const soon = open.filter(e => e.start && last(e) >= t && e.start <= addDays(t, 7)).sort(byDate);
  const imp = open.filter(e => e.star).sort(byDate);
  const day = shown().filter(e => e.start && e.start <= S.day && last(e) >= S.day).sort(byDate);
  const sec = (n, l, c = '') => l.length ? `<section class="${c}"><h3>${n} <span>${l.length}</span></h3>${l.map(e => row(e)).join('')}</section>` : '';
  const listing = S.q || S.view === 'list';
  $('#side').hidden = listing; $('main').classList.toggle('one', !!listing);
  $('#side').innerHTML = S.loaded && !list.length ? `<section><h3>첫 일정 등록</h3><p class="empty">본사 안내 이미지를 올리거나, 화면을 캡처한 뒤 이 페이지에서 Ctrl+V로 붙여넣으세요.</p></section>` :
    `<section><h3>${nice(S.day)}</h3>${day.map(e => row(e, false)).join('') || '<p class="empty">일정이 없습니다.</p>'}<button class="add" id="addday">+ 이 날짜에 추가</button></section>
    ${sec('지난 일정, 완료 확인 필요', late, 'alert')}${sec('날짜 미정', un, 'alert')}${sec('7일 안에 할 일', soon)}
    <section class="impbox"><h3>★ 중요 일정 <span>${imp.length}</span></h3>${imp.map(e => row(e)).join('') || '<p class="empty">일정을 열어 "중요 표시"를 누르면 여기에 모입니다.</p>'}</section>`;
  if ($('#addday')) $('#addday').onclick = () => openEdit(null, S.day);
}

/* ---------- 대화상자 ---------- */
function dialog(html, cls = '') {
  const d = document.createElement('dialog'); d.className = cls; d.innerHTML = html; document.body.append(d);
  d.addEventListener('close', () => d.remove()); d.showModal();
  $$('[data-close]', d).forEach(b => b.onclick = () => d.close());
  return d;
}
const ask = (msg, yes) => new Promise(r => { const d = dialog(`<h2>${esc(msg)}</h2><div class="foot"><button class="btn" data-close>취소</button><button class="btn danger" id="y">${esc(yes)}</button></div>`, 'small'); let v = false; $('#y', d).onclick = () => { v = true; d.close(); }; d.addEventListener('close', () => r(v)); });

function openAcademy(e) {
  const f = (n, v) => v ? `<dt>${n}</dt><dd>${linkify(v)}</dd>` : '';
  dialog(`<div class="dhead"><span class="tag acad" style="--k:${e.color}">학원행사 · ${esc(e.kind)}</span><button class="btn icon" data-close aria-label="닫기">✕</button></div><h2>${esc(e.title)}</h2>
    <dl>${f('날짜', nice(e.start) + (e.end ? ' ~ ' + nice(e.end) : '') + (e.time ? ' ' + e.time : ''))}${f('장소', e.place)}${f('대상', e.grades)}${f('담당', e.staff)}</dl>${e.content ? `<h3>메모</h3><div class="text">${linkify(e.content)}</div>` : ''}
    <div class="foot"><small>수정은 학원 행사 일정표에서 합니다.</small><span></span><a class="btn" href="${ACADEMY_URL}" target="_blank" rel="noopener noreferrer">학원 행사 일정표 열기 ↗</a></div>`);
}
async function openDetail(id) {
  const a = S.acad.find(x => x.id === id); if (a) return openAcademy(a);
  const e = S.events.find(x => x.id === id); if (!e) return;
  const links = (e.links || []).filter(l => safeUrl(l.url));
  const d = dialog(`<div class="dhead"><span class="tag t-${esc(e.type)}">${TYPES[e.type] || '기타'}</span><span class="dd">${e.done ? '완료' : dday(e)}</span><button class="btn icon" data-close aria-label="닫기">✕</button></div>
    <h2>${e.star ? '<i class="star">★</i>' : ''}${esc(e.title)}</h2>
    <dl><dt>날짜</dt><dd>${e.start ? nice(e.start) + (e.end ? ' ~ ' + nice(e.end) : '') : '미정'} ${esc(time(e))}</dd>${e.place ? `<dt>장소</dt><dd>${linkify(e.place)}</dd>` : ''}${e.supplies ? `<dt>준비물</dt><dd>${esc(e.supplies)}</dd>` : ''}</dl>
    ${links.map(l => `<div class="lk"><a class="btn" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer"><b>${esc(l.label || '링크 열기')} ↗</b><small>${esc(l.url)}</small></a>${l.unsure ? '<small class="warn">이미지에서 읽은 주소입니다. 열리지 않으면 원본과 대조하세요.</small>' : ''}</div>`).join('')}
    ${e.memo ? `<h3>내 메모</h3><div class="text">${linkify(e.memo)}</div>` : ''}${e.content ? `<h3>안내 내용</h3><div class="text">${linkify(e.content)}</div>` : ''}
    <div id="pic"></div>
    <div class="foot"><button class="btn danger" id="del">삭제</button><button class="btn" id="st">${e.star ? '★ 중요 해제' : '☆ 중요 표시'}</button><button class="btn" id="ics">휴대폰 달력에 추가</button><span></span><button class="btn" id="ed">수정</button><button class="btn primary" id="ok">${e.done ? '할 일로 되돌리기' : '완료'}</button></div>`);
  $('#del', d).onclick = () => { d.close(); patch(id, { deletedAt: Date.now() }); toast('휴지통으로 옮겼습니다', () => patch(id, { deletedAt: null })); };
  $('#st', d).onclick = () => { d.close(); patch(id, { star: !e.star }); toast(e.star ? '중요 표시를 해제했습니다' : '중요 일정으로 표시했습니다', () => patch(id, { star: !!e.star })); };
  $('#ed', d).onclick = () => { d.close(); openEdit(e); };
  $('#ok', d).onclick = () => { d.close(); toggle(id); };
  $('#ics', d).onclick = () => e.start ? ics([e]) : toast('날짜를 먼저 정해 주세요');
  if (e.imageId) try { const im = await store.get('images', e.imageId); if (im && /^data:image\//.test(im.data)) $('#pic', d).innerHTML = `<h3>원본 이미지</h3><img class="orig" src="${esc(im.data)}" alt="원본 안내 이미지">`; } catch { $('#pic', d).innerHTML = '<p class="empty">원본 이미지는 인터넷에 연결되면 볼 수 있습니다.</p>'; }
}

const linkRow = l => `<div class="lrow"><input data-l="label" placeholder="이름" aria-label="링크 이름" value="${esc(l.label)}"><input data-l="url" placeholder="https://" aria-label="링크 주소" value="${esc(l.url)}"><button type="button" class="btn" data-go>열기</button><button type="button" class="btn icon" data-rm aria-label="링크 삭제">✕</button>${l.unsure ? '<small class="warn">두 번 읽은 결과가 달랐습니다. 원본과 한 글자씩 대조하세요.</small>' : ''}</div>`;
function bindLinks(box, list) {
  const wire = () => $$('.lrow', box).forEach(r => {
    $('[data-rm]', r).onclick = () => r.remove();
    $('[data-go]', r).onclick = () => { const u = safeUrl($('[data-l=url]', r).value.trim()); u ? window.open(u, '_blank', 'noopener') : toast('주소가 올바르지 않습니다. https:// 로 시작해야 합니다'); };
  });
  box.innerHTML = list.map(linkRow).join(''); wire();
  return { add: () => { box.insertAdjacentHTML('beforeend', linkRow({ label: '', url: '' })); wire(); },
    read: () => $$('.lrow', box).map(r => { const url = $('[data-l=url]', r).value.trim(), was = list.find(l => l.url === url); return { label: $('[data-l=label]', r).value.trim(), url: url && !/^https?:\/\//i.test(url) ? 'https://' + url : url, ...(was?.unsure ? { unsure: true } : {}) }; }).filter(l => l.url) };
}
const typeSel = v => `<select name="type">${Object.entries(TYPES).map(([k, n]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
const whenFields = e => `<label>구분${typeSel(e.type)}</label><label>날짜<input type="date" name="start" value="${esc(e.start)}"></label><label>종료일<input type="date" name="end" value="${esc(e.end)}"></label><label>시작<input type="time" name="time" value="${esc(e.time)}"></label><label>종료<input type="time" name="endTime" value="${esc(e.endTime)}"></label><label>장소<input name="place" value="${esc(e.place)}"></label>`;
const read = f => Object.fromEntries($$('[name]', f).map(i => [i.name, i.type === 'checkbox' ? i.checked : i.value.trim()]));
const check = v => !v.title ? '제목을 입력해 주세요' : v.end && !v.start ? '시작 날짜를 입력해 주세요' : v.end && v.end < v.start ? '종료일이 시작일보다 빠릅니다' : '';

function openEdit(e, day) {
  const v = e || { title: '', type: 'due', start: day || today(), links: [] };
  const d = dialog(`<form><div class="dhead"><h2>${e ? '일정 수정' : '일정 추가'}</h2><button type="button" class="btn icon" data-close aria-label="닫기">✕</button></div>
    <label>제목<input name="title" value="${esc(v.title)}" required></label><div class="fields">${whenFields(v)}</div>
    <label class="inline"><input type="checkbox" name="star" ${v.star ? 'checked' : ''}> 중요 표시</label>
    <h3>링크</h3><div id="links"></div><button type="button" class="add" id="al">+ 링크 추가</button>
    <label>준비물<input name="supplies" value="${esc(v.supplies)}"></label><label>내 메모<textarea name="memo" rows="3">${esc(v.memo)}</textarea></label><label>안내 내용<textarea name="content" rows="8">${esc(v.content)}</textarea></label>
    <div class="foot"><button type="button" class="btn" data-close>취소</button><button class="btn primary">저장</button></div></form>`);
  const L = bindLinks($('#links', d), v.links || []); $('#al', d).onclick = L.add;
  $('form', d).onsubmit = ev => {
    ev.preventDefault(); const n = read(d), bad = check(n); if (bad) return toast(bad);
    n.links = L.read(); if (n.end === n.start) n.end = '';
    if (e) patch(e.id, n); else save([['set', 'events', store.newId(), { ...n, done: false, createdAt: Date.now(), updatedAt: Date.now() }]]);
    if (n.start) { S.day = n.start; S.month = n.start.slice(0, 7); }
    d.close(); draw(); toast('저장했습니다');
  };
}

/* ---------- 이미지·글로 등록 ---------- */
let cap = null; // {d, drafts, cur}
const STEP = { model: '인식 도구 준비 중… (처음 한 번은 약 30MB를 내려받습니다)', read: '글자를 읽는 중…', link: '링크 주소를 다시 확인하는 중…' };
function openCapture() {
  if (cap) return;
  const d = dialog(`<div class="dhead"><h2>안내 등록</h2><button class="btn icon" data-x aria-label="닫기">✕</button></div><div id="cap"></div>`, 'wide');
  cap = { d, drafts: [], cur: null };
  const tryClose = async () => { keep(); const n = cap.drafts.length; if (!n || await ask(`아직 저장하지 않은 안내 ${n}건이 있습니다. 닫을까요?`, '저장하지 않고 닫기')) d.close(); };
  $('[data-x]', d).onclick = tryClose;
  d.addEventListener('cancel', e => { if (e.target !== d) return; e.preventDefault(); tryClose(); });
  d.addEventListener('close', () => { cap.drafts.forEach(x => x.src && URL.revokeObjectURL(x.src)); cap = null; });
  drawCap();
}
function addFiles(files) {
  const imgs = files.filter(f => f.type.startsWith('image/'));
  if (!imgs.length) return toast('이미지 파일만 올릴 수 있습니다');
  if (!cap) openCapture(); else keep();
  for (const f of imgs) {
    const x = { id: crypto.randomUUID(), blob: f, src: URL.createObjectURL(f), base: today(), state: 'busy', msg: '차례를 기다리는 중…' };
    cap.drafts.push(x); cap.cur ||= x;
    const upd = () => cap?.cur === x ? drawCap() : cap && drawTabs();
    readImage(f, s => { x.msg = STEP[s]; if (cap?.cur === x && $('#msg')) $('#msg').textContent = x.msg; })
      .then(({ lines }) => { const r = linesToText(lines, S.settings.fixes); x.text = r.text; x.unsure = r.unsure; analyze(x); x.state = 'ok'; })
      .catch(e => { console.error(e); x.state = 'ok'; x.text = ''; x.fail = '글자를 읽지 못했습니다. 이미지를 보고 직접 입력하거나, 메시지 글을 복사해 붙여넣으세요.'; analyze(x); }).finally(upd);
  }
  drawCap();
}
function analyze(x) {
  const r = parseNotice(x.text, x.base);
  x.supplies = r.supplies; x.links = r.links.map(l => ({ ...l, ...(x.unsure?.includes(l.url) ? { unsure: true } : {}) }));
  x.items = (r.items.length ? r.items : [{ title: r.title, start: '', end: '', time: '', endTime: '', place: '', type: 'due', warn: '날짜를 찾지 못했습니다. 비워 두면 "날짜 미정"으로 저장됩니다' }]).map(i => ({ ...i, on: true }));
}
// 화면에 입력한 값을 초안에 옮겨 둔다
function keep() {
  const x = cap?.cur; if (!x || x.state !== 'ok' || !$('#items')) return;
  x.text = $('#txt').value; x.links = x.L.read(); x.supplies = $('#sup').value.trim();
  x.items = $$('.item', cap.d).map((el, i) => ({ ...x.items[i], ...read(el) }));
}
const twin = i => i.start && live().find(e => e.start === i.start && similar(e.title, i.title) >= 0.35);
function drawTabs() { const t = $('#ctabs'); if (!t) return; t.hidden = cap.drafts.length < 2; t.innerHTML = cap.drafts.map((x, i) => `<button data-i="${i}" aria-pressed="${x === cap.cur}">${i + 1}${x.state === 'busy' ? ' 읽는 중' : ''}</button>`).join(''); $$('button', t).forEach(b => b.onclick = () => { keep(); cap.cur = cap.drafts[b.dataset.i]; drawCap(); }); }
function drawCap() {
  if (!cap) return;
  const box = $('#cap', cap.d), x = cap.cur;
  if (!x) {
    box.innerHTML = `<button class="dropz" id="pick"><b>이미지 선택</b><span>여러 장을 한 번에 고르거나, 끌어다 놓거나, Ctrl+V로 붙여넣을 수 있습니다.</span></button>
      <p class="or">메시지를 복사할 수 있다면 글로 붙여넣는 편이 링크까지 정확합니다.</p><textarea id="paste" rows="7" placeholder="안내 메시지 글 붙여넣기" aria-label="안내 메시지"></textarea><div class="foot"><button class="btn primary" id="pg">글에서 일정 찾기</button></div>`;
    $('#pick').onclick = () => $('#file').click();
    $('#pg').onclick = () => { const text = $('#paste').value.trim(); if (!text) return toast('안내 글을 붙여넣어 주세요'); const n = { id: crypto.randomUUID(), text, base: today(), state: 'ok' }; analyze(n); cap.drafts.push(n); cap.cur = n; drawCap(); };
    return;
  }
  const pic = x.src ? `<a href="${x.src}" target="_blank" title="크게 보기"><img src="${x.src}" alt="올린 안내 이미지"></a>` : '';
  if (x.state === 'busy') { box.innerHTML = `<div class="tabs" id="ctabs"></div><div class="rev"><div class="pic">${pic}</div><div class="busy"><i></i><p id="msg" role="status">${x.msg}</p></div></div>`; return drawTabs(); }
  box.innerHTML = `<div class="tabs" id="ctabs"></div>${x.fail ? `<p class="warn">${x.fail}</p>` : ''}
   <div class="rev"><div class="pic">${pic}<label>읽은 내용<textarea id="txt" rows="${x.src ? 9 : 16}">${esc(x.text)}</textarea></label>
     <div class="again"><label>받은 날짜<input type="date" id="base" value="${x.base}"></label><button class="btn" id="re">다시 분석</button></div></div>
   <div><h3>찾은 일정 <span>${x.items.length}</span></h3><div id="items">${x.items.map((i, k) => { const t = twin(i); return `<fieldset class="item"><div class="ihead"><label class="inline"><input type="checkbox" name="on" ${i.on ? 'checked' : ''}> 저장</label><label class="inline"><input type="checkbox" name="star" ${i.star ? 'checked' : ''}> 중요</label></div>
     <label>제목<input name="title" value="${esc(i.title)}"></label><div class="fields">${whenFields(i)}</div>${i.warn ? `<p class="warn">${esc(i.warn)}</p>` : ''}${t ? `<p class="warn">같은 날 비슷한 일정이 있습니다: ${esc(t.title)}. 같은 업무라면 '저장'을 끄세요.</p>` : ''}</fieldset>`; }).join('')}</div>
     <button class="add" id="ai">+ 일정 더 추가</button>
     <h3>링크</h3><div id="links"></div><button class="add" id="al">+ 링크 추가</button><label>준비물<input id="sup" value="${esc(x.supplies)}"></label></div></div>
   <div class="foot"><button class="btn" id="skip">이 안내 빼기</button><span></span><button class="btn primary" id="sv">저장</button></div>`;
  drawTabs();
  x.L = bindLinks($('#links', cap.d), x.links); $('#al', cap.d).onclick = x.L.add;
  $('#ai').onclick = () => { keep(); x.items.push({ on: true, title: '', type: 'due', start: '' }); drawCap(); };
  $('#re').onclick = () => { x.text = $('#txt').value; x.base = $('#base').value || today(); x.fail = ''; analyze(x); drawCap(); };
  const next = () => { x.src && URL.revokeObjectURL(x.src); cap.drafts = cap.drafts.filter(y => y !== x); cap.cur = cap.drafts[0] || null; cap.cur ? drawCap() : cap.d.close(); };
  $('#skip').onclick = next;
  $('#sv').onclick = async () => {
    keep(); const on = x.items.filter(i => i.on); if (!on.length) return toast('저장할 일정을 선택해 주세요');
    const bad = on.map(check).find(Boolean); if (bad) return toast(bad);
    $('#sv').disabled = true;
    const ops = [], now = Date.now(); let imageId = '';
    if (x.blob) try { const data = await shrink(x.blob); imageId = store.newId(); ops.push(['set', 'images', imageId, { data, createdAt: now }]); } catch (e) { console.error(e); toast('원본 이미지는 저장하지 못했습니다'); }
    for (const { on: _, warn, ...i } of on) ops.push(['set', 'events', store.newId(), { ...i, end: i.end === i.start ? '' : i.end, star: !!i.star, supplies: x.supplies, links: x.links, content: x.text, memo: '', imageId, done: false, createdAt: now, updatedAt: now }]);
    save(ops); const f = on.find(i => i.start); if (f) { S.day = f.start; S.month = f.start.slice(0, 7); }
    if (!cap) return draw();
    next(); draw(); toast(`일정 ${on.length}건을 저장했습니다`);
  };
}
addEventListener('paste', e => { if (!S.user) return; const f = [...(e.clipboardData?.files || [])].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addFiles(f); } });
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); if (S.user) addFiles([...e.dataTransfer.files]); } });

/* ---------- 설정·백업 ---------- */
function download(name, type, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
function ics(list) {
  const t = s => String(s || '').replace(/\\/g, '\\\\').replace(/[,;]/g, '\\$&').replace(/\r?\n/g, '\\n'), c = s => s.replace(/-/g, '');
  const fold = l => { const o = []; let cur = '', n = 0; for (const ch of l) { const b = new TextEncoder().encode(ch).length; if (n + b > 73) { o.push(cur); cur = ' '; n = 1; } cur += ch; n += b; } return [...o, cur].join('\r\n'); };
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const utc = (d, h, plus = 0) => new Date(new Date(`${d}T${h}:00`).getTime() + plus).toISOString().replace(/[-:]|\.\d+/g, '');
  const ev = list.map(e => ['BEGIN:VEVENT', `UID:${e.id}@work-schedule`, `DTSTAMP:${stamp}`,
    ...(e.time ? [`DTSTART:${utc(e.start, e.time)}`, `DTEND:${e.endTime && (last(e) + e.endTime) > (e.start + e.time) ? utc(last(e), e.endTime) : utc(last(e), e.time, 36e5)}`] : [`DTSTART;VALUE=DATE:${c(e.start)}`, `DTEND;VALUE=DATE:${c(addDays(last(e), 1))}`]),
    `SUMMARY:${t((e.type === 'due' ? '[마감] ' : '') + e.title)}`, `LOCATION:${t(e.place)}`, `DESCRIPTION:${t([e.memo, ...(e.links || []).map(l => l.url), e.content].filter(Boolean).join('\n'))}`,
    // 시각이 없는 일정은 하루 전 오전 9시와 당일 오전 9시, 있는 일정은 하루 전과 1시간 전
    ...(e.time ? ['-P1D', '-PT1H'] : ['-PT15H', 'PT9H']).flatMap(g => ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${t(e.title)}`, `TRIGGER:${g}`, 'END:VALARM']), 'END:VEVENT']).flat();
  download('업무일정.ics', 'text/calendar', ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//work-schedule//KO', ...ev, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n');
}
function openMenu() {
  const trash = S.events.filter(e => e.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  const d = dialog(`<div class="dhead"><h2>설정과 백업</h2><button class="btn icon" data-close aria-label="닫기">✕</button></div>
    <h3>자주 틀리는 글자 교정</h3><p class="empty">이미지를 읽을 때 왼쪽 글자를 오른쪽으로 바꿉니다. 한 줄에 하나씩 적으세요. 예: 마이매솔 → 마이매쓸</p><textarea id="fx" rows="4" aria-label="글자 교정">${esc(S.settings.fixes.map(f => `${f.from} → ${f.to}`).join('\n'))}</textarea><button class="btn" id="fs">교정 저장</button>
    <h3>내보내기</h3><div class="btns"><button class="btn" id="ia">남은 일정을 휴대폰 달력으로(.ics)</button><button class="btn" id="bk">전체 백업 받기</button><button class="btn" id="rs">백업 불러오기</button></div><input type="file" id="rf" accept=".json" hidden>
    <h3>휴지통 <span>${trash.length}</span></h3>${trash.map(e => `<div class="tr"><span>${esc(e.title)}<small> ${e.start ? nice(e.start) : '날짜 미정'}</small></span><button class="btn" data-rv="${esc(e.id)}">복원</button></div>`).join('') || '<p class="empty">비어 있습니다.</p>'}${trash.length ? '<button class="btn danger" id="em">휴지통 비우기</button>' : ''}
    <div class="foot"><small>${esc(S.user.email || S.user.displayName || '')}</small><span></span><button class="btn" id="so">로그아웃</button></div>`);
  $('#fs', d).onclick = () => { const fixes = $('#fx', d).value.split('\n').map(l => l.split(/→|->/).map(s => s.trim())).filter(p => p[0] && p[1] !== undefined).map(([from, to]) => ({ from, to })); save([['set', 'settings', 'main', { fixes }]]); toast(`교정 ${fixes.length}개를 저장했습니다`); };
  $('#ia', d).onclick = () => { const l = live().filter(e => !e.done && e.start && last(e) >= today()); l.length ? ics(l) : toast('남은 일정이 없습니다'); };
  $('#bk', d).onclick = async () => { const images = await store.all('images'); download(`업무일정_백업_${today()}.json`, 'application/json', JSON.stringify({ app: 'work-schedule', events: S.events, images, settings: S.settings })); };
  $('#rs', d).onclick = () => $('#rf', d).click();
  $('#rf', d).onchange = async ev => {
    try {
      const b = JSON.parse(await ev.target.files[0].text()); if (b.app !== 'work-schedule' || !Array.isArray(b.events)) throw 0;
      const have = new Set(S.events.map(e => e.id)), add = b.events.filter(e => e.id && !have.has(e.id)), need = new Set(add.map(e => e.imageId));
      const ops = [...add.map(({ id, ...v }) => ['set', 'events', id, v]), ...(b.images || []).filter(i => need.has(i.id)).map(({ id, ...v }) => ['set', 'images', id, v])];
      for (let i = 0; i < ops.length; i += 8) save(ops.slice(i, i + 8));
      d.close(); toast(`없던 일정 ${add.length}건을 불러왔습니다`);
    } catch { toast('이 프로그램의 백업 파일이 아닙니다'); }
  };
  $$('[data-rv]', d).forEach(b => b.onclick = () => { patch(b.dataset.rv, { deletedAt: null }); d.close(); toast('복원했습니다'); });
  if ($('#em', d)) $('#em', d).onclick = async () => {
    if (!await ask(`휴지통의 일정 ${trash.length}건을 완전히 지울까요? 되돌릴 수 없습니다.`, '완전히 지우기')) return;
    const gone = new Set(trash.map(e => e.id)), used = new Set(S.events.filter(e => !gone.has(e.id)).map(e => e.imageId));
    const ops = [...trash.map(e => ['delete', 'events', e.id]), ...[...new Set(trash.map(e => e.imageId))].filter(i => i && !used.has(i)).map(i => ['delete', 'images', i])];
    for (let i = 0; i < ops.length; i += 400) save(ops.slice(i, i + 400));
    d.close(); toast('휴지통을 비웠습니다');
  };
  $('#so', d).onclick = () => { d.close(); store.signOut(); };
}
// 자정이 지나면 D-day를 다시 계산한다
let seen = today(); setInterval(() => { if (seen !== today()) { seen = today(); draw(); } }, 60000);
