// 허리 통증을 고른 하체 날 (정책 23절, 2026-12-04 사용자 결정). 허리 통증 다섯 번(10/29~12/3)은 모두 운동하는 도중에
// 깊이 앉는 스쿼트 계열에서 났다. 그날은 바를 등에 얹는 스쿼트(axial)와 불가리안을 빼고, 벤치까지만 앉는 고블릿 박스 스쿼트
// 하나와 무릎이나 엉덩이만 쓰는 운동으로 짠다. 평소 하체 날에도 바를 등에 얹는 스쿼트는 하루 한 종목이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { freshState } from '../../app/js/core/schema.js';
import * as T from '../../app/js/core/session.js';
import { replacementCandidates, isAvailable, missingCoreSlots, BACK_DAY } from '../../app/js/core/plan.js';
import { profileFor, heavyEligible } from '../../app/js/core/coach.js';
import { EMPHASIS } from '../../app/js/core/catalog.js';
import { guideFor } from '../../app/js/core/guide.js';
import { exerciseImages } from '../../app/js/core/media.js';

// isAvailable 은 그날 확인을 실제 오늘 날짜로 읽는다(무릎 날과 같다). 그래서 이 파일은 실제 시각을 쓴다.
const now = new Date();
const MINUTES = [30, 45, 60, 75, 90];
const CHIPS = [null, ...EMPHASIS.lower.map((x) => x.id)];
const mains = (e) => e.sets.filter((z) => z.type !== 'warmup').length;
const setsOf = (s) => Object.fromEntries(s.session.exercises.map((e) => [e.exerciseId, mains(e)]));
// 설명은 운동 이름 같은 묶음을 줄이 꺾이지 않는 칸(U+00A0)으로 붙인다. 비교할 때는 보통 칸으로 본다.
const plain = (s) => String(s ?? '').split(String.fromCharCode(0xa0)).join(' ');

function lowerDay({ minutes = 60, pain = 'back', emphasis = null, intensity = 'normal', energy = 'normal' } = {}) {
  const s = freshState();
  T.setCheck(s, { minutes, pain, intensity, energy }, { now });
  T.createSession(s, { part: 'lower', now, emphasis });
  return s;
}

test('허리 날 하체: 바를 등에 얹는 스쿼트와 불가리안이 없고, 복합 운동은 스쿼트 자리의 고블릿 박스 스쿼트 하나다', () => {
  for (const emphasis of CHIPS) for (const minutes of MINUTES) {
    const s = lowerDay({ minutes, emphasis });
    const tag = `${emphasis || '강조 없음'} ${minutes}분`;
    const ps = s.session.exercises.map((e) => profileFor(s, e.exerciseId));
    assert.ok(!ps.some((p) => p.axial || p.role === 'unilateral'), `${tag}: ${ps.map((p) => p.id)}`);
    assert.deepEqual(ps.filter((p) => p.compound).map((p) => p.id), ['goblet_box_squat'], tag);
    assert.equal(s.session.exercises.find((e) => e.slot === 'squat')?.exerciseId, 'goblet_box_squat', tag);
    for (const e of s.session.exercises) {
      const most = profileFor(s, e.exerciseId).compound ? BACK_DAY.maxCompound : BACK_DAY.maxSets;
      assert.ok(mains(e) <= most, `${tag} ${e.exerciseId} ${mains(e)}세트`);
    }
    assert.ok(s.session.estimatedMinutes <= minutes * 1.06, `${tag}: 예상 ${s.session.estimatedMinutes}분`);
    for (const slot of BACK_DAY.skip) assert.ok(s.session.skipSlots.includes(slot), tag);
    assert.deepEqual(missingCoreSlots(s), [], `${tag}: 일부러 비운 편측 자리는 빠진 핵심 동작이 아니다`);
  }
});

test('허리 날 하체: 남는 시간에는 기구 운동을 4세트까지 늘리고, 가볍게 하거나 피곤한 날은 3세트까지만 늘린다', () => {
  assert.deepEqual(setsOf(lowerDay({ minutes: 60 })), { goblet_box_squat: 3, legcurl: 4, leg_extension: 4, abduction: 4 });
  for (const easy of [{ intensity: 'light' }, { energy: 'tired' }]) {
    const s = lowerDay({ minutes: 60, ...easy });
    assert.ok(s.session.exercises.every((e) => mains(e) <= 3), JSON.stringify(setsOf(s)));
    assert.match(s.session.planNote, /세트를 3개까지 늘려도 고른 60분보다 짧게 끝납니다/);
  }
});

test('허리 날 미리보기 설명: 뺀 운동과 멈추는 기준을 말하고, 짧게 끝나는 날은 그 이유도 말한다. 무게와 횟수는 적지 않는다', () => {
  const short = plain(lowerDay({ minutes: 30 }).session.planNote);
  assert.match(short, /바를 등에 얹는 스쿼트와 불가리안을 빼고/);
  assert.match(short, /고블릿 박스 스쿼트를 하다가 허리가 운동 전보다 더 아프면 그 운동은 거기서 끝내고/);
  assert.doesNotMatch(short, /짧게 끝납니다|무거운 세트/);
  assert.match(lowerDay({ minutes: 90 }).session.planNote, /세트를 4개까지 늘려도 고른 90분보다 짧게 끝납니다/);
  for (const minutes of MINUTES) assert.doesNotMatch(lowerDay({ minutes }).session.planNote, /kg|\d+회/);
  assert.equal(lowerDay({ pain: 'none' }).session.planNote, undefined);
});

test('허리 날에 근력 중심을 골라도 고블릿 박스 스쿼트는 무거운 날이 되지 않고, 설명이 그 이유를 말한다', () => {
  const s = lowerDay({ minutes: 30, intensity: 'strength', energy: 'good' });
  assert.ok(!s.session.exercises.some((e) => e.heavy), JSON.stringify(setsOf(s)));
  assert.ok(s.session.estimatedMinutes <= 30 * 1.06, `예상 ${s.session.estimatedMinutes}분`);
  assert.match(plain(s.session.planNote), /근력 중심을 골랐어도 허리가 불편한 날에는 무거운 세트를 넣지 않습니다/);
  assert.equal(heavyEligible(profileFor(s, 'goblet_box_squat')), false);
  const usual = lowerDay({ minutes: 45, pain: 'none', intensity: 'strength', energy: 'good' });
  assert.equal(usual.session.exercises.find((e) => e.heavy)?.exerciseId, 'squat', '평소 근력 중심은 그대로 첫 스쿼트가 무거운 날');
});

test('허리 날에는 바를 등에 얹는 스쿼트가 교체 후보에서도 빠지고, 평소에는 후보에 남는다', () => {
  const back = lowerDay();
  const box = back.session.exercises.find((e) => e.exerciseId === 'goblet_box_squat');
  const ids = replacementCandidates(back, box, now).map((x) => x.id);
  assert.ok(!ids.includes('squat') && !ids.includes('smith_squat'), ids.join(' '));
  assert.ok(ids.includes('db_squat'), '바를 얹지 않는 스쿼트는 고를 수 있다');
  for (const id of ['squat', 'smith_squat']) assert.equal(isAvailable(back, profileFor(back, id)), false, id);
  const usual = lowerDay({ pain: 'none' });
  const sq = usual.session.exercises.find((e) => e.slot === 'squat');
  const usualIds = replacementCandidates(usual, sq, now).map((x) => x.id);
  assert.ok(usualIds.includes('smith_squat') && usualIds.includes('goblet_box_squat'), usualIds.join(' '));
});

test('허리 날에 다시 추천을 눌러도 바를 등에 얹는 스쿼트로 돌아가지 않고 복합 운동은 하나다', () => {
  const s = lowerDay();
  T.regenerateSession(s, { now });
  const ids = s.session.exercises.map((e) => e.exerciseId);
  assert.ok(!ids.some((id) => profileFor(s, id).axial), ids.join(' '));
  assert.deepEqual(ids.filter((id) => profileFor(s, id).compound), ['goblet_box_squat'], ids.join(' '));
  assert.ok(s.session.planNote);
});

test('평소 하체 날: 바를 등에 얹는 스쿼트는 하루 한 종목이고, 고블릿 박스 스쿼트는 계획에 들지 않는다', () => {
  for (const pain of ['none', 'knee']) for (const emphasis of CHIPS) for (const minutes of MINUTES) {
    const s = lowerDay({ minutes, pain, emphasis });
    const ids = s.session.exercises.map((e) => e.exerciseId);
    const tag = `${pain} ${emphasis || '강조 없음'} ${minutes}분: ${ids.join(' ')}`;
    assert.ok(ids.filter((id) => profileFor(s, id).axial).length <= 1, tag);
    assert.ok(!ids.includes('goblet_box_squat'), tag);
    assert.equal(s.session.planNote, undefined, tag);
  }
});

test('그날 확인한 통증은 세션 기록에 남는다. 통증이 없거나 그날 고르지 않았으면 남기지 않는다', () => {
  const done = (s) => { T.completeRemaining(s, null, { now }); T.finishSession(s, { now }); return s.history.at(-1); };
  assert.equal(done(lowerDay()).pain, 'back');
  assert.equal(done(lowerDay({ pain: 'knee' })).pain, 'knee');
  assert.ok(!('pain' in done(lowerDay({ pain: 'none' }))));
  const s = freshState();
  T.setCheck(s, { minutes: 45 }, { now });
  T.createSession(s, { part: 'push', now });
  assert.ok(!('pain' in done(s)), '고르지 않은 통증은 기본값(없음)이라 남기지 않는다');
});

test('고블릿 박스 스쿼트: 허리 날에만 계획에 들고, 그림 두 장과 덤벨 드는 법, 멈추는 기준을 안내한다', () => {
  const p = profileFor(freshState(), 'goblet_box_squat');
  assert.deepEqual([p.part, p.manualOnly, p.backDay, p.compound, p.axial], ['lower', true, true, true, false]);
  const imgs = exerciseImages('goblet_box_squat');
  assert.equal(imgs.length, 2);
  for (const src of imgs) assert.ok(existsSync(fileURLToPath(new URL(`../../app/${src}`, import.meta.url))), src);
  const g = guideFor('goblet_box_squat');
  assert.match(g.how[0], /덤벨 하나/);
  assert.match(g.how[1], /벤치에 살짝 닿으면/);
  assert.ok(g.caution.some((x) => /운동 전보다 더 아프면/.test(x)), g.caution.join(' / '));
});
