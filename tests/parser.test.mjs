import test from 'node:test'; import assert from 'node:assert/strict';
import { parseNotice, resolveDate, findDates, findTime, fixUrl, findLinks, linesToText, similar } from '../public/js/parser.js';
const B = '2026-12-30';
const pick = (t, b = B) => parseNotice(t, b).items.map(i => [i.start, i.type, i.title, i.time].join('|'));

test('목록형 일정: 날짜별로 나누고 같은 날 회신 문장은 합친다', () => assert.deepEqual(pick(`3. 공통 장표 제작 및 배포 일정
• 1월 7일(목): 공통 장표 1차 제작 및 제출 완료
• 1월 8일(금): 장표 검토 및 수정·보완 완료
• 1월 11일(월): 최종 장표 현장 배포
1차 장표는 1월 7일(목)까지 본 메일로 회신 부탁드립니다.`), ['2027-01-07|due|공통 장표 1차 제작 및 제출|', '2027-01-08|due|장표 검토 및 수정·보완|', '2027-01-11|event|최종 장표 현장 배포|']));
test('~ 날짜까지 = 마감', () => assert.deepEqual(pick(`[마이매쓸 파일럿 보고서 작성 안내]\n안녕하세요.\n·보고서 작성 기한\n~1/3(일)까지\n2.3월 운영 계획`), ['2027-01-03|due|마이매쓸 파일럿 보고서 작성|']));
test('행사 + 금일 중 마감', () => {
  const r = parseNotice(`홍길동\n안녕하세요, 원장님\n내일 진행되는 교과 BM 송년 워크샵과 관련하여\n아래와 같이 안내드립니다.\n교과 BM 송년 워크샵\n-일시:12월16일(수)오후1시\n-장소: 본사 대회의실\n-준비물: 개인 노트북 지참\n주차 관련 안내\n자차로 참석하시는 원장님들께서는\n금일 중 사전 주차 등록을 반드시 완\n료해 주시기 바랍니다.`, B);
  assert.deepEqual(r.items.map(i => [i.start, i.type, i.title, i.time, i.place]), [['2026-12-15', 'due', '교과 BM 송년 워크샵 - 사전 주차 등록', '', ''], ['2026-12-16', 'event', '교과 BM 송년 워크샵', '13:00', '본사 대회의실']]);
  assert.equal(r.supplies, '개인 노트북 지참');
});
test('회의 시각', () => assert.deepEqual(pick(`[Mathology2 파일럿 회의 공지]\n내년 3월 유료 전환\n오는 12월 2차 파일럿\n회의 안내\n일시: 11월 11일(수) 오후1시 30분~\n방식:온라인ZOOM 회의`), ['2026-11-11|event|Mathology2 파일럿 회의|13:30']));
test('제목 속 행사일과 마감을 따로 뽑는다', () => assert.deepEqual(pick(`[11/5 에듀토크 사전 체크리스트 안내]\n확인및작성기한:11/1(일)까지\n시트 링크:https://link24.kr/3u61tXP\n1.공지 탭: 내용 확인`), ['2026-11-01|due|에듀토크 사전 체크리스트|', '2026-11-05|event|에듀토크|']));
test('제출일 라벨 다음 줄', () => assert.deepEqual(pick(`[27 겨울 메타 세미나 공통 장표 제작]\n금일 요청 메일을 발송드렸습니다.\n1차 공통 장표 제출일\n1월7일(목)\n정한 제출일이오니`), ['2027-01-07|due|27 겨울 메타 세미나 공통 장표 제작|']));
test('연도 추정과 요일 불일치 경고', () => {
  assert.equal(resolveDate(0, 11, 20, '금', B).date, '2026-11-20');
  assert.ok(resolveDate(0, 1, 7, '수', B).warn);
  assert.equal(resolveDate(0, 2, 30, '', B), null);
});
test('기간·시각', () => {
  assert.equal(findDates('1/3(일) ~ 1/5(화)', B)[0].end, '2027-01-05');
  assert.equal(findDates('2027년 1월 7일 ~ 9일', B)[0].end, '2027-01-09');
  assert.equal(findDates('https://a.kr/1/3', B).length, 0);
  assert.deepEqual(findTime('오후 1시 30분 ~ 3시'), { time: '13:30', endTime: '15:00' });
  assert.deepEqual(findTime('14:00~15:30'), { time: '14:00', endTime: '15:30' });
});
test('링크 교정', () => {
  assert.equal(fixUrl('https.//docs.qooqle.com/spreadsheets/d/x/edit?qid=1#qid=1'), 'https://docs.google.com/spreadsheets/d/x/edit?gid=1#gid=1');
  assert.equal(fixUrl('hitps://link24.kr/3u61tXP'), 'https://link24.kr/3u61tXP');
  assert.equal(fixUrl('https://cmsmq-a.paqes.dev'), 'https://cmsmq-a.pages.dev');
  assert.equal(findLinks('시트 링크: https://a.kr/x)')[0].label, '시트 링크');
  assert.equal(linesToText([{ text: '제목' }, { text: '링크: https://a.kr/x', url: true, sure: false }, { text: '4' }]).unsure[0], 'https://a.kr/x');
});
test('날짜가 없으면 빈 목록, 유사도', () => {
  assert.deepEqual(pick('안녕하세요\n그냥 공지입니다'), []);
  assert.ok(similar('공통 장표 1차 제작 및 제출', '27 겨울 메타 세미나 공통 장표 제작') >= 0.35);
});
test('띄어쓰기가 사라져도 금일 중 마감을 찾는다', () => {
  assert.deepEqual(pick('[송년 워크샵 안내]\n내일 진행되는\n일시: 12월 16일(수)\nWorks를통해금일 중사전주차등록을반드시완\n료해 주시기 바랍니다.')[0], '2026-12-15|due|송년 워크샵 - 사전주차등록|');
  assert.equal(linesToText([{ text: '시 트 링 크: 가' }]).text, '시트링크: 가');
});
test('잘못 읽힌 괄호와 점만 있는 줄', () => {
  const t = linesToText([{ text: '송년 워크샵' }, { text: '.' }, { text: '일시: 12월 16일(수] 오후 1시' }]).text;
  assert.deepEqual(pick(t), ['2026-12-16|event|송년 워크샵|13:00']);
});

import { toEvents } from '../public/js/academy.js';
test('학원행사: 설정·월간·연간 문서와 홍보 할 일은 가져오지 않는다', () => {
  const r = toEvents([{ id: '_config', types: [{ key: 'info', name: '설명회', color: '#FFE94D' }, { key: 'x', name: '나쁜색', color: 'red;}' }] }, { id: '_mo_2027-01', days: {} }, { id: '_ym_2027-01', date: '2027-01-01' },
    { id: 'a1', date: '2027-01-15', endDate: '2027-01-10', time: '19:30', type: 'info', title: '개강 설명회', tasks: [{ label: '블로그 홍보글' }] }, { id: 'a2', date: '2027-01-16', type: 'x', title: '' }, { id: 'a3', title: '날짜 없음' }]);
  assert.deepEqual(r.map(e => [e.id, e.title, e.kind, e.color, e.end, e.time]), [['acad:a1', '개강 설명회', '설명회', '#FFE94D', '', '19:30'], ['acad:a2', '나쁜색', '나쁜색', '#8a9691', '', '']]);
  assert.ok(!JSON.stringify(r).includes('블로그'));
});
