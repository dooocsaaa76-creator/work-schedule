// 학원 행사 일정표(academy-schedule)의 '학원행사'만 실시간으로 읽는다. 쓰기는 하지 않는다.
// 아래 값은 그 페이지에 이미 공개된 웹용 설정이며, 수정 권한은 그쪽 보안 규칙이 막는다.
const V = 'https://www.gstatic.com/firebasejs/13.5.1';
const config = { apiKey: 'AIzaSyAjTCKXNj_ePnucsShtGs6FB_fRA-kD61s', authDomain: 'teamschedule-59b79.firebaseapp.com', projectId: 'teamschedule-59b79', appId: '1:45864931538:web:7c4a1cce8cd7eaaceddd0b' };
export const ACADEMY_URL = 'https://dooocsaaa76-creator.github.io/academy-schedule/';
const DAY = /^\d{4}-\d{2}-\d{2}$/, HHMM = /^\d{2}:\d{2}$/;

// 문서 목록 → 달력용 행사. '_'로 시작하는 문서(설정·월간·연간)와 홍보 할 일(tasks)은 버린다.
export function toEvents(docs) {
  const types = Object.fromEntries((docs.find(d => d.id === '_config')?.types || []).map(t => [t.key, t]));
  const s = v => typeof v === 'string' ? v.trim() : '';
  return docs.filter(d => !d.id.startsWith('_') && DAY.test(d.date)).map(d => {
    const t = types[d.type] || {};
    return {
      id: 'acad:' + d.id, acad: true, type: 'acad', kind: s(t.name) || '학원행사', color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#8a9691',
      title: s(d.title) || s(t.name) || '학원행사', start: d.date, end: DAY.test(d.endDate) && d.endDate > d.date ? d.endDate : '',
      time: HHMM.test(d.time) ? d.time : '', endTime: '', place: s(d.place), staff: s(d.staff), grades: s(d.grades), content: s(d.memo), links: [],
    };
  });
}

export function watchAcademy(cb, err) {
  let stop = null, off = false;
  (async () => {
    const [{ initializeApp, getApps }, A, F] = await Promise.all([import(`${V}/firebase-app.js`), import(`${V}/firebase-auth.js`), import(`${V}/firebase-firestore.js`)]);
    const app = getApps().find(a => a.name === 'academy') || initializeApp(config, 'academy'), auth = A.getAuth(app);
    await auth.authStateReady();
    if (!auth.currentUser) await A.signInAnonymously(auth); // 그 페이지의 방문자와 같은 읽기 전용 접속
    if (off) return;
    stop = F.onSnapshot(F.collection(F.getFirestore(app), 'academyEvents'), s => cb(toEvents(s.docs.map(d => ({ ...d.data(), id: d.id })))), err);
  })().catch(err);
  return () => { off = true; stop?.(); };
}
