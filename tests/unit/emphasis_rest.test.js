// 강조한 날 반대쪽 덜기 (정책 15절, 2026-11-30 사용자 결정). 가슴 날은 어깨 프레스를 빼고,
// 반대쪽을 이번 주(최근 7일)에 이미 했으면 그쪽 운동을 모두 빼서 그날은 강조한 쪽만 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshState } from '../../app/js/core/schema.js';
import * as T from '../../app/js/core/session.js';
import { emphasisRest, missingCoreSlots, muscleSets } from '../../app/js/core/plan.js';

const now = new Date(2026, 11, 1, 17, 0);
const slots = (s) => s.session.exercises.map((e) => e.slot);
const mains = (e) => e.sets.filter((z) => z.type !== 'warmup').length;
const exOf = (s, m) => s.session.exercises.filter((e) => e.primary.includes(m));

function start(s, minutes, emphasis, at = now, date = null) {
  T.setCheck(s, { minutes, intensity: 'normal', energy: 'normal' }, { now: at });
  T.createSession(s, { part: 'push', now: at, emphasis, date });
  return s.session;
}

// 지난 밀기를 계획대로 다 하고 마친 기록
function pastPush(s, date, emphasis) {
  const at = new Date(`${date}T18:00:00`);
  start(s, 45, emphasis, at, date);
  T.completeRemaining(s, null, { now: at });
  T.finishSession(s, { now: at });
}

test('가슴 강조: 어깨 프레스 자리를 비우고 가슴 운동을 하나 더 넣으며, 레터럴 레이즈는 2세트 남긴다', () => {
  const s = freshState();
  start(s, 30, null);
  assert.ok(slots(s).includes('vertical_push'), '강조가 없으면 어깨 프레스가 있다');
  start(s, 30, 'chest');
  assert.ok(!slots(s).includes('vertical_push'), slots(s).join());
  assert.ok(exOf(s, 'chest').length >= 2, `가슴 운동 ${exOf(s, 'chest').length}개`);
  const lateral = s.session.exercises.find((e) => e.slot === 'lateral_delt');
  assert.ok(lateral && mains(lateral) === 2, '옆 어깨는 유지로 2세트');
  assert.deepEqual(s.session.skipSlots, ['vertical_push']);
  assert.deepEqual(missingCoreSlots(s), [], '일부러 비운 자리는 빠진 핵심 동작으로 보지 않는다');
  assert.equal(s.session.emphasisNote, '');
});

test('어깨 PT 를 한 주의 가슴 강조는 가슴만 짜고, 어느 기록 때문인지 미리보기에 보인다', () => {
  const s = freshState();
  T.logPT(s, { date: '2026-11-26', parts: ['push'], sets: 14, emphasis: { push: 'shoulder' } });
  start(s, 45, 'chest');
  assert.ok(!slots(s).some((x) => x === 'vertical_push' || x === 'lateral_delt'), slots(s).join());
  assert.equal(exOf(s, 'side_delt').length + exOf(s, 'front_delt').length, 0);
  assert.ok(exOf(s, 'chest').length >= 3, `가슴 운동 ${exOf(s, 'chest').length}개`);
  assert.ok(slots(s).includes('triceps'), '삼두는 그대로');
  assert.equal(s.session.emphasisNote, '어깨는 11/26\u00a0PT에서 했으니 오늘 계획에서 뺐습니다.');
  assert.deepEqual(missingCoreSlots(s), []);
  T.regenerateSession(s, { now });
  assert.ok(!slots(s).includes('lateral_delt'), '다시 추천해도 같은 규칙');
  assert.match(s.session.emphasisNote, /^어깨는 11\/26.PT에서/);
});

test('운동을 옮겨 적지 않은 어깨 PT 는 가슴을 한 것으로 치지 않아, 어깨 강조 날에도 벤치 2세트를 남긴다', () => {
  const s = freshState();
  T.logPT(s, { date: '2026-11-26', parts: ['push'], sets: 14, emphasis: { push: 'shoulder' } });
  assert.ok(muscleSets(s, 'chest', now) >= 10 / 3, '주간 세트 추정으로는 가슴이 유지 세트를 넘는다');
  assert.deepEqual(emphasisRest(s, 'push', 'shoulder', now).skipSlots, []);
  start(s, 30, 'shoulder');
  const bench = s.session.exercises.find((e) => e.slot === 'horizontal_push');
  assert.ok(bench && mains(bench) === 2, slots(s).join());
  // 같은 PT 를 옮겨 적었고 가슴 운동이 없으면 그대로 센다
  s.history[0].ptExercises = [{ exerciseId: 'ohp', sets: [{}, {}, {}, {}] }, { exerciseId: 'lateral', sets: [{}, {}, {}, {}] }];
  assert.deepEqual(emphasisRest(s, 'push', 'shoulder', now).skipSlots, []);
  s.history[0].ptExercises.push({ exerciseId: 'bench', sets: [{}, {}, {}, {}] });
  assert.ok(emphasisRest(s, 'push', 'shoulder', now).skipSlots.includes('horizontal_push'), '옮겨 적은 가슴 운동은 센다');
});

test('세트 수 없이 기록한 어깨 PT 도 어깨를 한 것으로 친다 (직접 한 기록이 없어 세트 추정이 0이어도)', () => {
  const s = freshState();
  T.logPT(s, { date: '2026-11-26', parts: ['push'], emphasis: { push: 'shoulder' } });
  assert.equal(muscleSets(s, 'side_delt', now), 0, '세트 추정은 0');
  assert.deepEqual(emphasisRest(s, 'push', 'chest', now).skipSlots, ['vertical_push', 'lateral_delt']);
  s.history[0].emphasis = null;
  assert.deepEqual(emphasisRest(s, 'push', 'chest', now).skipSlots, ['vertical_push'], '강조 없이 기록한 PT 는 세트 추정으로만 본다');
});

test('가슴을 강조한 밀기를 한 주의 어깨 강조는 어깨만 짠다', () => {
  const s = freshState();
  pastPush(s, '2026-11-28', 'chest');
  assert.equal(s.history.at(-1).emphasis, 'chest');
  start(s, 45, 'shoulder');
  assert.equal(exOf(s, 'chest').length, 0, slots(s).join());
  assert.ok(exOf(s, 'side_delt').length >= 2);
  assert.equal(s.session.emphasisNote, '가슴은 11/28\u00a0Push에서 했으니 오늘 계획에서 뺐습니다.');
  assert.deepEqual(missingCoreSlots(s), []);
});

test('가슴 날에 남긴 레터럴 2세트만으로는 어깨를 한 주로 치지 않는다', () => {
  const s = freshState();
  pastPush(s, '2026-11-28', 'chest');
  start(s, 30, 'chest');
  assert.ok(slots(s).includes('lateral_delt'), slots(s).join());
  assert.equal(s.session.emphasisNote, '');
});

test('7일이 지난 기록, 삼두 강조, 다른 부위 강조, 강조 없음은 빼는 자리가 없다', () => {
  const s = freshState();
  T.logPT(s, { date: '2026-11-24', parts: ['push'], sets: 14, emphasis: { push: 'shoulder' } });
  assert.deepEqual(emphasisRest(s, 'push', 'chest', now), { skipSlots: ['vertical_push'], note: '' }, '11/24 는 최근 7일 밖');
  assert.deepEqual(emphasisRest(s, 'push', 'triceps', now).skipSlots, []);
  assert.deepEqual(emphasisRest(s, 'pull', 'lats', now).skipSlots, []);
  assert.deepEqual(emphasisRest(s, 'lower', 'glute', now).skipSlots, []);
  assert.deepEqual(emphasisRest(s, 'push', null, now).skipSlots, []);
  start(s, 45, null);
  assert.equal(s.session.skipSlots, undefined);
});
