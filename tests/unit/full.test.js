// 전신 날 (정책 25절, 2026-11-30 사용자 결정): 하체, 밀기, 당기기의 핵심 운동을 한 종목씩 하고,
// 세션은 전신 한 줄로, 운동 기록은 운동마다 원래 부위로 남긴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshState, normalizeState } from '../../app/js/core/schema.js';
import * as T from '../../app/js/core/session.js';
import { buildPlan, weeklySets, daysSince, sessionParts, recommendPart, replacementCandidates, FULL_EXTRA_SLOTS, FULL_SETS } from '../../app/js/core/plan.js';
import { profileFor, recoverySuggested } from '../../app/js/core/coach.js';
import { CORE_SLOTS, PART_LABEL } from '../../app/js/core/catalog.js';

const now = new Date(2026, 10, 30, 17, 0);
const partOf = (s, id) => profileFor(s, id).part;
const isLowerCompound = (s, id) => partOf(s, id) === 'lower' && !!profileFor(s, id).compound;

function planOf(s, minutes) {
  s.check = { ...s.check, minutes, intensity: 'normal', energy: 'normal' };
  return buildPlan(s, 'full', minutes, now);
}

function finishedFull(minutes = 30) {
  const s = freshState();
  T.setCheck(s, { minutes, intensity: 'normal', energy: 'normal' }, { now });
  T.createSession(s, { part: 'full', now });
  T.completeRemaining(s, null, { now });
  const ses = structuredClone(s.session);
  T.finishSession(s, { now });
  return { s, ses, h: s.history.at(-1) };
}

test('전신 30분: 하체, 밀기, 당기기의 첫 핵심 자리에서 한 종목씩 2세트, 하체 복합 운동은 하나', () => {
  const s = freshState();
  const { planned, estimatedMinutes } = planOf(s, 30);
  const mains = planned.slice(0, 3);
  assert.deepEqual(new Set(mains.map((x) => partOf(s, x.id))), new Set(['lower', 'push', 'pull']));
  for (const x of mains) assert.equal(x.slot, CORE_SLOTS[partOf(s, x.id)][0], x.id);
  assert.ok(planned.every((x) => x.sets === FULL_SETS.base));
  assert.equal(planned.filter((x) => isLowerCompound(s, x.id)).length, 1);
  assert.ok(planned.length <= 4);
  assert.ok(estimatedMinutes <= 30 * 1.06, `${estimatedMinutes}분`);
});

test('전신 보조 운동은 부위를 돌아가며 고르고, 하체 보조는 복합 운동이 아니다. 세트는 시간 안에서 2~3개', () => {
  const s = freshState();
  for (const minutes of [45, 60, 75, 90]) {
    const { planned, estimatedMinutes } = planOf(s, minutes);
    const acc = planned.slice(3);
    const firstParts = acc.slice(0, 3).map((x) => partOf(s, x.id));
    assert.equal(new Set(firstParts).size, firstParts.length, `${minutes}분: ${firstParts}`);
    assert.equal(planned.filter((x) => isLowerCompound(s, x.id)).length, 1, `${minutes}분`);
    for (const x of acc) assert.ok(FULL_EXTRA_SLOTS[partOf(s, x.id)].includes(x.slot), `${minutes}분 ${x.id} ${x.slot}`);
    assert.ok(planned.every((x) => x.sets >= FULL_SETS.base && x.sets <= FULL_SETS.max), `${minutes}분`);
    assert.ok(estimatedMinutes <= minutes * 1.06, `${minutes}분 계획이 ${estimatedMinutes}분`);
  }
});

test('전신 기록: 세션은 전신 한 줄, 운동 기록은 원래 부위로 남아 부위별 주간 세트와 지난 날짜에 들어간다', () => {
  const { s, ses, h } = finishedFull(30);
  assert.equal(h.part, 'full');
  assert.equal(PART_LABEL[h.part], '전신');
  const recs = s.performance.filter((p) => p.sessionId === h.id);
  assert.deepEqual(new Set(recs.map((p) => p.part)), new Set(['lower', 'push', 'pull']));
  assert.deepEqual(new Set(sessionParts(s, h)), new Set(['lower', 'push', 'pull']));
  for (const part of ['lower', 'push', 'pull']) {
    const planned = ses.exercises.filter((e) => e.part === part).reduce((a, e) => a + e.sets.filter((z) => z.type === 'main').length, 0);
    assert.equal(weeklySets(s, part, now), planned, part);
    assert.equal(daysSince(s, part, now), 0, part);
  }
  assert.equal(weeklySets(s, 'core', now), 0);
  assert.equal(daysSince(s, 'core', now), 99);
  // 오늘 전신을 했으면 추가 운동은 하체, 밀기, 당기기를 다시 권하지 않는다
  assert.equal(recommendPart(s, now, { extra: true }).part, 'core');
});

test('전신 기록은 백업을 다시 불러와도 남는다', () => {
  const { s, h } = finishedFull(30);
  const n = normalizeState(JSON.parse(JSON.stringify(s)));
  assert.equal(n.history.find((x) => x.id === h.id)?.part, 'full');
});

test('전신 세션의 교체 후보는 그 운동의 원래 부위에서 고른다', () => {
  const s = freshState();
  T.setCheck(s, { minutes: 30 }, { now });
  T.createSession(s, { part: 'full', now });
  for (const e of s.session.exercises) {
    const c = replacementCandidates(s, e, now);
    assert.ok(c.length > 0, e.exerciseId);
    assert.ok(c.every((x) => x.part === e.part), `${e.exerciseId}: ${[...new Set(c.map((x) => x.part))]}`);
  }
});

test('기록 수정에서 전신으로 바꾸면 운동 기록은 원래 부위로, 다른 부위로 바꾸면 모두 그 부위로', () => {
  const s = freshState();
  T.setCheck(s, { minutes: 30 }, { now });
  T.createSession(s, { part: 'push', now });
  s.session.exercises = ['bench', 'curl'].map((id) => T.makeEntry(s, id, { part: 'push', minutes: 30 }));
  T.completeRemaining(s, null, { now });
  T.finishSession(s, { now });
  const id = s.history.at(-1).id;
  const parts = () => Object.fromEntries(s.performance.filter((p) => p.sessionId === id).map((p) => [p.exerciseId, p.part]));
  assert.deepEqual(parts(), { bench: 'push', curl: 'push' });
  T.updateHistoryPart(s, id, 'full');
  assert.deepEqual(parts(), { bench: 'push', curl: 'pull' });
  T.updateHistoryPart(s, id, 'push');
  assert.deepEqual(parts(), { bench: 'push', curl: 'push' });
});

test('전신의 근육통 제안은 상체와 하체 중 더 아픈 쪽으로 본다', () => {
  assert.equal(recoverySuggested({ upperDoms: 0, lowerDoms: 2 }, 'full'), true);
  assert.equal(recoverySuggested({ upperDoms: 2, lowerDoms: 0 }, 'full'), true);
  assert.equal(recoverySuggested({ upperDoms: 1, lowerDoms: 1 }, 'full'), false);
});
