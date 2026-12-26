import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importAny } from '../../app/js/core/migrate.js';
import { freshState } from '../../app/js/core/schema.js';
import { profileFor, lastPerformance, prescribe, warmupPlan } from '../../app/js/core/coach.js';
import { buildPlan, recommendPart, effectiveCheck, checkConfirmed, isAvailable, keptMains } from '../../app/js/core/plan.js';
import { localISODate as localISO } from '../../app/js/core/util.js';
import { setCheck } from '../../app/js/core/session.js';
import { CORE_SLOTS, ALL_CATALOG } from '../../app/js/core/catalog.js';
import { guideFor } from '../../app/js/core/guide.js';

const v7 = () => importAny(JSON.parse(readFileSync(new URL('../fixtures/v7_synthetic.json', import.meta.url), 'utf8'))).state;
const rx = (state, id) => prescribe(profileFor(state, id), lastPerformance(state, id));
const perf = (exerciseId, sets, extra = {}) => ({ sessionId: 's', date: '2026-09-20', part: 'push', exerciseId, name: exerciseId, sets: sets.map(([weight, reps, rir = null]) => ({ type: 'main', weight, reps, rir, split: false, done: true })), effort: null, ...extra });

test('처방: 벤치 50kg×8 두 세트가 상한(8) 도달 → 55kg(바벨은 5kg 단위), 하한 6회부터', () => {
  const r = rx(v7(), 'bench');
  assert.deepEqual([r.kind, r.weight, r.reps], ['increase', 55, 6]);
});

test('처방: 랫풀다운 50×8, 57×5, 65×5 → 범위 안을 채운 50kg 유지, 9회', () => {
  const r = rx(v7(), 'lat');
  assert.deepEqual([r.kind, r.weight, r.reps], ['hold', 50, 9]);
});

test('처방: 풀업 체중 10·10 (범위 6~10) → 상한 도달 안내', () => {
  const r = rx(v7(), 'pullup');
  assert.deepEqual([r.kind, r.weight, r.reps], ['bw_top', null, 10]);
});

test('처방: 하한 미만만 있으면 약 10% 감량, 증량 단위로 내림', () => {
  const s = freshState();
  s.performance.push(perf('bench', [[60, 4], [60, 3]]));
  const r = rx(s, 'bench');
  assert.deepEqual([r.kind, r.weight, r.reps], ['decrease', 50, 6]);
});

test('처방: 느낌이 한계면 상한을 채워도 증량하지 않는다', () => {
  const s = freshState();
  s.performance.push(perf('bench', [[50, 8], [50, 8]], { effort: 'hard' }));
  assert.equal(rx(s, 'bench').kind, 'hold');
});

test('처방: assist 는 상한 도달 시 보조중량을 줄인다', () => {
  const s = freshState();
  s.prefs.pullup = { loadMode: 'assist', increment: 5 };
  s.performance.push(perf('pullup', [[30, 10], [30, 10]]));
  const r = rx(s, 'pullup');
  assert.deepEqual([r.kind, r.weight], ['increase', 25]);
});

test('처방: 기록 없음 → 중량 비움, 보정 안내', () => {
  const r = rx(freshState(), 'bench');
  assert.equal(r.kind, 'first');
  assert.equal(r.weight, null);
});

test('워밍업: 첫 복합 60kg → 30, 40, 50 (체중·고립 운동은 없음)', () => {
  const s = freshState();
  assert.deepEqual(warmupPlan(profileFor(s, 'bench'), 60, 'full').map((x) => x.weight), [30, 40, 50]);
  assert.deepEqual(warmupPlan(profileFor(s, 'pullup'), 60, 'full'), []);
  assert.deepEqual(warmupPlan(profileFor(s, 'lateral'), 10, 'short'), []);
});

test('워밍업: 바벨은 빈 봉 20kg보다 가볍게 나오지 않는다 (12/12 오버헤드프레스 메모)', () => {
  const s = freshState();
  // 본세트 25kg 의 60%는 15kg 이지만 봉이 20kg라 워밍업은 20kg 하나다.
  assert.deepEqual(warmupPlan(profileFor(s, 'ohp'), 25, 'short').map((x) => x.weight), [20]);
  assert.deepEqual(warmupPlan(profileFor(s, 'squat'), 30, 'full').map((x) => x.weight), [20, 25]);
  // 감량 처방도 봉 아래로 내려가지 않는다.
  const r = prescribe(profileFor(s, 'ohp'), { sets: [{ type: 'main', done: true, weight: 20, reps: 3 }] });
  assert.equal(r.weight, 20);
});

for (const part of ['push', 'pull', 'lower']) {
  for (const minutes of [30, 45, 60, 75]) {
    test(`계획: ${part} ${minutes}분은 핵심 슬롯을 모두 채우고 중복이 없다`, () => {
      const s = freshState();
      s.check.minutes = minutes;
      const p = buildPlan(s, part, minutes);
      for (const slot of CORE_SLOTS[part]) assert.ok(p.planned.some((x) => x.slot === slot), slot);
      assert.equal(new Set(p.planned.map((x) => x.id)).size, p.planned.length);
      assert.equal(p.planned.filter((x) => x.warmupLevel === 'full').length, 1, '첫 복합운동만 full 워밍업');
    });
  }
}

test('계획: Core 는 항신전, 항회전, 항측굴 3종 이상', () => {
  const p = buildPlan(freshState(), 'core', 30);
  assert.ok(p.planned.length >= 3);
  for (const slot of CORE_SLOTS.core) assert.ok(p.planned.some((x) => x.slot === slot), slot);
});

test('계획: 장비 끔이나 영구 사용 불가 운동은 제외', () => {
  const s = freshState();
  s.settings.equipment.bench_rack = false;
  s.settings.unavailableExercises = ['row'];
  assert.ok(!buildPlan(s, 'push', 60).planned.some((x) => x.id === 'bench'));
  assert.ok(!buildPlan(s, 'pull', 60).planned.some((x) => x.id === 'row'));
});

test('추천: 매우 피곤 → 휴식, PT 요일 → PT, 일요일 휴무 → Core, 무릎 통증 → Lower 제외', () => {
  const s = freshState();
  const thu = new Date(2026, 8, 24, 10), sun = new Date(2026, 8, 27, 10), mon = new Date(2026, 8, 28, 10);
  setCheck(s, { energy: 'very_tired' }, { now: mon });
  assert.equal(recommendPart(s, mon).part, 'rest');
  setCheck(s, { energy: 'normal' }, { now: thu });
  assert.equal(recommendPart(s, thu).part, 'pt');
  assert.equal(recommendPart(s, sun).part, 'core');
  setCheck(s, { pain: 'knee' }, { now: mon });
  assert.notEqual(recommendPart(s, mon).part, 'lower');
  setCheck(s, { pain: 'none' }, { now: thu });
  s.history.push({ id: 'pt', date: '2026-09-24', part: 'push', source: 'pt', workSets: 0 });
  assert.equal(recommendPart(s, thu).part, 'done', 'PT 기록 후에는 오늘 완료로 본다');
});

test('추천: 오늘 운동을 마쳤으면 PT 요일이어도 완료 표시, 추가 운동은 오늘 한 부위를 뺀다', () => {
  const s = freshState();
  const thu = new Date(2026, 9, 1, 20);
  s.settings.ptDay = 4;
  assert.equal(recommendPart(s, thu).part, 'pt');
  s.history.push({ id: 'x', date: '2026-10-01', part: 'lower', source: 'manual', workSets: 13 });
  assert.equal(recommendPart(s, thu).part, 'done');
  const extra = recommendPart(s, thu, { extra: true });
  assert.ok(['push', 'pull', 'core'].includes(extra.part), extra.part);
  s.history.push({ id: 'y', date: '2026-10-01', part: 'push', source: 'manual', workSets: 10 }, { id: 'z', date: '2026-10-01', part: 'pull', source: 'manual', workSets: 10 });
  assert.equal(recommendPart(s, thu, { extra: true }).part, 'core', '큰 부위를 다 했으면 짧은 Core');
});

test('컨디션: 어제 고른 피로·근육통은 오늘 추천에 쓰지 않고, 시간·강도는 오늘 다시 골라야 확인된다', () => {
  const s = freshState();
  const d1 = new Date(2026, 8, 29, 10), d2 = new Date(2026, 8, 30, 10);
  setCheck(s, { energy: 'very_tired', lowerDoms: 3, minutes: 30, intensity: 'normal' }, { now: d1 });
  assert.equal(recommendPart(s, d1).part, 'rest');
  assert.deepEqual([...checkConfirmed(s, d1)].sort(), ['energy', 'intensity', 'lowerDoms', 'minutes']);
  assert.equal(effectiveCheck(s, d2).energy, 'normal');
  assert.equal(effectiveCheck(s, d2).lowerDoms, 0);
  assert.notEqual(recommendPart(s, d2).part, 'rest');
  assert.deepEqual(checkConfirmed(s, d2), []);
  setCheck(s, { intensity: 'strength' }, { now: d2 });
  assert.deepEqual(checkConfirmed(s, d2), ['intensity']);
  assert.equal(s.check.lowerDoms, 0, '날짜가 바뀌면 어제 근육통 값은 기본값으로');
  assert.throws(() => setCheck(s, { minutes: 33 }, { now: d2 }));
});

test('추천 설명: 쉰 기간, 부족한 근육, 채운 근육을 문장으로', async () => {
  const { explainRecommendation } = await import('../../app/js/core/plan.js');
  const s = v7();
  const now = new Date(2026, 8, 25, 10);
  const rec = recommendPart(s, now);
  assert.equal(rec.part, 'lower');
  const lines = explainRecommendation(s, rec, now);
  assert.match(lines[0], /하체 운동 기록이 아직 없어요/);
  assert.ok(lines.some((l) => /대퇴사두·햄스트링·둔근 세트가 목표의 절반도/.test(l)));
  assert.ok(!lines.some((l) => /채웠어요/.test(l)), '합성 데이터는 가슴 6세트라 아직 미달');
  s.performance.push(perf('cable_fly', [[10, 12], [10, 12], [10, 12], [10, 12]], { date: '2026-09-24' }));
  assert.ok(explainRecommendation(s, rec, now).some((l) => /가슴은 이번 주 목표 세트를 채웠어요/.test(l)));
  const { josa } = await import('../../app/js/core/plan.js');
  assert.deepEqual([josa('이두', '은', '는'), josa('하체', '을', '를'), josa('가슴·삼두', '은', '는'), josa('등·이두', '을', '를')], ['이두는', '하체를', '가슴·삼두는', '등·이두를']);
});

test('PT 요일은 확정이 아니다: 오늘 PT 없어요를 누르면 일반 추천', () => {
  const s = freshState();
  const thu = new Date(2026, 9, 1, 10);
  s.settings.ptDay = 4;
  assert.equal(recommendPart(s, thu).part, 'pt');
  s.check.noPtDate = '2026-10-01';
  assert.ok(['push', 'pull', 'lower'].includes(recommendPart(s, thu).part));
  assert.equal(recommendPart(s, new Date(2026, 9, 8, 10)).part, 'pt', '다음 주 목요일은 다시 PT 날');
});

test('등 보조 종목: 메인이 광배를 채우면 등 보조(아이소레터럴 로우)를 먼저, 지난번에 했으면 랫풀과 번갈아', () => {
  const at = new Date(2026, 9, 20, 18, 0);
  const ids = (s) => buildPlan(s, 'pull', 45, at).planned.map((x) => x.id);
  const s = freshState();
  const first = ids(s);
  assert.ok(first.includes('pullup') && first.includes('row'), '메인 수직·수평 당기기는 매번 유지');
  assert.ok(first.includes('iso_row') && !first.includes('lat'), '풀업과 겹치는 랫풀보다 수평 당기기 보조');
  // 지난 Pull 세션(2주 전, 주간 볼륨 창 밖)에 아이소레터럴 로우를 했다면 이번엔 랫풀
  s.performance.push({ sessionId: 'p1', date: '2026-10-06', part: 'pull', exerciseId: 'iso_row', primary: ['back', 'upper_back'], secondary: ['biceps', 'rear_delt'], sets: [{ type: 'main', weight: 20, reps: 10, done: true }] });
  const second = ids(s);
  assert.ok(second.includes('lat') && !second.includes('iso_row'), second.join(','));
  assert.ok(second.includes('pullup') && second.includes('row'));
});

test('코어: 기본 항회전은 누워서 하는 데드버그, 오늘 무릎 통증이면 버드독은 후보에서도 빠진다 (12/14 버드독 메모)', () => {
  const at = new Date(2026, 9, 20, 18, 0);
  const s = freshState();
  assert.ok(buildPlan(s, 'core', 30, at).planned.some((x) => x.id === 'deadbug'));
  const bird = profileFor(s, 'bird_dog');
  assert.equal(isAvailable(s, bird), true);
  // 무릎 통증은 오늘 확인한 값일 때만 믿는다 (known-issues 11)
  s.check = { ...s.check, pain: 'knee', day: localISO(new Date()), confirmed: ['pain'] };
  assert.equal(isAvailable(s, bird), false);
  assert.equal(isAvailable(s, profileFor(s, 'shoulder_tap')), true);
});

test('추가 운동: 일요일(헬스장 휴무)에 Core 를 마쳤으면 Core 를 다시 권하지 않는다', () => {
  const sun = new Date(2026, 9, 4, 20, 0);
  const s = freshState();
  s.history.push({ id: 'c1', date: '2026-10-04', part: 'core', source: 'recommended', workSets: 8 });
  const r = recommendPart(s, sun, { extra: true });
  assert.notEqual(r.part, 'core');
  assert.equal(r.part, 'rest');
  // 평일에 Push 와 Pull, Lower 를 다 해서 막힌 경우에도 Core 를 했으면 Core 는 빠진다
  const wed = new Date(2026, 9, 7, 20, 0);
  for (const p of ['push', 'pull', 'lower', 'core']) s.history.push({ id: `w_${p}`, date: '2026-10-07', part: p, source: 'manual', workSets: 6 });
  assert.equal(recommendPart(s, wed, { extra: true }).part, 'rest');
});

test('코어: 30분이면 굽히기(윗배와 아랫배)가 먼저, 버티기가 뒤인 4~8종목', () => {
  const p = buildPlan(freshState(), 'core', 30, new Date(2026, 9, 11, 18, 0), { home: true }).planned;
  assert.ok(p.length >= 4 && p.length <= 8, String(p.length));
  assert.deepEqual(p.slice(0, 2).map((x) => x.slot), ['core_flexion', 'core_flexion_lower']);
  assert.ok(p.some((x) => x.slot === 'core_anti_extension') && p.some((x) => x.slot === 'core_lateral'));
  const firstHold = p.findIndex((x) => ['core_anti_extension', 'core_anti_rotation', 'core_lateral'].includes(x.slot));
  assert.ok(p.slice(firstHold).every((x) => !x.slot.startsWith('core_flexion')), '굽히기는 버티기보다 앞');
});

test('코어: 시간이 남으면 같은 패턴의 두 번째 운동으로 채운다 (10/11 메모: 30분 골랐는데 20분에 끝남)', () => {
  const now = new Date(2026, 9, 11, 18, 0);
  const short = buildPlan(freshState(), 'core', 20, now, { home: true }).planned;
  assert.equal(short.filter((x) => x.slot !== 'stretch').length, 4, '20분은 핵심 4종목');
  const p = buildPlan(freshState(), 'core', 30, now, { home: true }).planned.filter((x) => x.slot !== 'stretch');
  assert.ok(p.length > 6, String(p.length));
  const roles = p.map((x) => x.slot);
  assert.ok(roles.filter((x) => x === 'core_flexion_lower').length === 2, '아랫배 두 번째 운동이 먼저 들어온다');
  assert.equal(new Set(p.map((x) => x.id)).size, p.length, '같은 운동은 두 번 넣지 않는다');
  const i = roles.indexOf('core_flexion_lower');
  assert.equal(roles[i + 1], 'core_flexion_lower', '같은 패턴끼리 붙어 있다');
});

test('미리보기 안내: 지난 같은 부위 세션과 같은 메인 운동만 이름을 돌려준다 (10/12 메모)', () => {
  const s = freshState();
  s.performance.push(
    { sessionId: 'p1', date: '2026-10-05', part: 'push', exerciseId: 'ohp', sets: [] },
    { sessionId: 'p1', date: '2026-10-05', part: 'push', exerciseId: 'lateral', sets: [] },
    { sessionId: 'p1', date: '2026-10-05', part: 'push', exerciseId: 'cable_fly', sets: [] });
  const session = { part: 'push', exercises: [
    { exerciseId: 'bench', slot: 'horizontal_push', name: '바벨 벤치프레스' },
    { exerciseId: 'ohp', slot: 'vertical_push', name: '바벨 오버헤드프레스' },
    { exerciseId: 'cable_fly', slot: 'chest_isolation', name: '케이블 플라이' }] };
  assert.deepEqual(keptMains(s, session, new Date(2026, 9, 12, 18, 0)), ['바벨 오버헤드프레스'], '보조 종목(플라이)은 빼고 메인만');
});

test('목표: 근력이면 복합 운동만 낮은 반복과 긴 휴식, 근지구력이면 12~15회, 운동별 직접 설정이 우선', () => {
  const s = freshState();
  assert.deepEqual(profileFor(s, 'lat').range, [8, 12]);
  s.settings.goal = 'strength';
  assert.deepEqual(profileFor(s, 'lat').range, [5, 8]);
  assert.ok(profileFor(s, 'lat').rest >= 180);
  assert.deepEqual(profileFor(s, 'curl').range, [8, 12], '고립 운동은 그대로');
  s.settings.goal = 'endurance';
  assert.deepEqual(profileFor(s, 'curl').range, [12, 15], 'ACSM 2009 초중급자 근지구력 10~15회 (11/23)');
  assert.deepEqual(profileFor(s, 'squat').range, [8, 12], '프리 스쿼트는 반복을 덜 늘린다 (12/26)');
  assert.deepEqual(profileFor(s, 'smith_squat').range, [12, 15]);
  assert.deepEqual(profileFor(s, 'abduction').range, [12, 20], '카탈로그 상한이 15회보다 높으면 그대로');
  assert.deepEqual(profileFor(s, 'plank').range, [20, 45], '시간형은 그대로');
  s.prefs.curl = { range: [6, 10] };
  assert.deepEqual(profileFor(s, 'curl').range, [6, 10]);
});

test('계획: 하체 추천에 카프는 넣지 않는다 (정책 19절)', () => {
  for (const minutes of [30, 45, 60, 90]) {
    const p = buildPlan(freshState(), 'lower', minutes);
    assert.ok(!p.planned.some((x) => x.slot === 'calf' || x.id === 'calf'), `${minutes}분`);
  }
});

test('강조 (정책 15절): 엉덩이는 둔근이 주인 운동이 앞, 스쿼트류는 2세트 유지', () => {
  const s = freshState();
  const p = buildPlan(s, 'lower', 60, new Date(), { emphasis: ['glute'] });
  assert.ok(['db_hip_thrust', 'sl_hip_thrust', 'abduction', 'cable_kickback'].includes(p.planned[0].id), p.planned[0].id);
  assert.equal(p.planned.find((x) => x.id === 'squat').sets, 2);
  const q = buildPlan(s, 'lower', 60, new Date(), { emphasis: ['quads'] });
  assert.equal(q.planned[0].id, 'squat', '앞 허벅지 강조는 그대로 스쿼트가 먼저');
});

test('강조: 삼두는 두 번째 삼두 운동이 들어오고, 종목이 하나뿐인 뒤 허벅지는 안내 이름을 돌려준다', () => {
  const s = freshState();
  const t = buildPlan(s, 'push', 60, new Date(), { emphasis: ['triceps'] });
  assert.ok(t.planned.some((x) => x.id === 'oh_cable_ext'));
  assert.ok(t.emphasisHits.length >= 2);
  assert.deepEqual(buildPlan(s, 'lower', 60, new Date(), { emphasis: ['hamstring'] }).emphasisHits, ['레그컬']);
  assert.deepEqual(buildPlan(s, 'lower', 60).emphasisHits, []);
});

test('장비: 발목 스트랩은 설정에서 켜기 전까지 없는 것으로 본다 (케이블 킥백 미추천)', async () => {
  const { isAvailable } = await import('../../app/js/core/plan.js');
  const { profileFor } = await import('../../app/js/core/coach.js');
  const s = freshState();
  delete s.settings.equipment.ankle_strap;
  assert.equal(isAvailable(s, profileFor(s, 'cable_kickback')), false);
  s.settings.equipment.ankle_strap = true;
  assert.equal(isAvailable(s, profileFor(s, 'cable_kickback')), true);
  assert.equal(isAvailable(s, profileFor(s, 'db_hip_thrust')), true);
});

test('바벨 운동은 양쪽 합으로 5kg 단위 (가장 작은 원판 2.5kg, 10/12와 10/19 메모)', () => {
  const s = freshState();
  for (const id of ['bench', 'ohp', 'squat']) assert.equal(profileFor(s, id).inc, 5, id);
  s.performance.push(perf('bench', [[60, 5], [60, 4], [50, 10], [50, 10]]));
  assert.equal(rx(s, 'bench').weight % 5, 0);
});

test('랫풀다운은 스택 눈금(5, 12.5, 20 … 7.5 간격)으로, 케이블은 5kg 아래로 내리지 않는다 (10/3 메모)', () => {
  const s = freshState();
  assert.deepEqual([profileFor(s, 'lat').start, profileFor(s, 'lat').inc], [5, 7.5]);
  s.performance.push(perf('lat', [[50, 12], [50, 12]]));
  assert.deepEqual([rx(s, 'lat').kind, rx(s, 'lat').weight], ['increase', 57.5]);
  s.performance.push(perf('lat', [[50, 5], [50, 4]], { date: '2026-09-21' }));
  assert.deepEqual([rx(s, 'lat').kind, rx(s, 'lat').weight], ['decrease', 42.5]);
  s.performance.push(perf('rear_cable', [[5, 8], [5, 7]]));
  assert.deepEqual([rx(s, 'rear_cable').kind, rx(s, 'rear_cable').weight], ['hold', 5], '가장 가벼운 칸이면 유지');
});

test('바이시클 크런치는 양쪽 합계라 목표를 짝수로 (10/11 메모: 23회는 할 수 없다)', () => {
  const s = freshState();
  s.performance.push(perf('bicycle_crunch', [[null, 22], [null, 22]]));
  const r = rx(s, 'bicycle_crunch');
  assert.equal(r.reps, 24);
  assert.match(r.note, /한쪽 12회씩/);
});

test('코어 항회전: 헬스장은 데드버그와 팰로프를 번갈아, 집에서는 지난번이 데드버그여도 데드버그 (12/18)', () => {
  const at = new Date(2026, 11, 19, 18, 0);
  const s = freshState();
  const anti = (st, where = {}) => buildPlan(st, 'core', 60, at, where).planned.find((x) => x.slot === 'core_anti_rotation')?.id;
  assert.equal(anti(s), 'deadbug');
  s.history.push({ id: 'c1', date: '2026-12-14', part: 'core', source: 'manual', workSets: 10 });
  s.performance.push(perf('deadbug', [[null, 10], [null, 10]], { part: 'core', date: '2026-12-14', sessionId: 'c1' }));
  assert.equal(anti(s), 'pallof');
  assert.equal(anti(s, { home: true }), 'deadbug');
});

test('번갈아 하는 운동의 하는 방법은 처방처럼 한 번마다 1회로 센다 (11/29 숄더 탭 메모, known-issues 65)', () => {
  const alt = ALL_CATALOG.filter((x) => x.alternating);
  assert.ok(alt.length >= 3);
  for (const x of alt) {
    const how = guideFor(x.id).how.join(' ');
    assert.match(how, /양쪽 한 번씩이 2회/, x.id);
    assert.doesNotMatch(how, /양쪽 한 번이 1회/, x.id);
  }
  const s = freshState();
  s.performance.push(perf('shoulder_tap', [[null, 18], [null, 18]], { part: 'core', effort: 'hard' }));
  assert.match(rx(s, 'shoulder_tap').note, /18회, 한쪽 9회씩/);
});
