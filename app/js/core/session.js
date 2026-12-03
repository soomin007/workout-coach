// 세션 상태 전이. 모든 함수는 전달받은 state(초안)를 직접 수정한다.
// 호출 측(store)은 structuredClone 한 초안에 적용하고 성공하면 교체하므로, 예외가 나면 아무것도 바뀌지 않는다.
// 사용자 확인(confirm)은 전이를 부르기 전에 UI 에서 끝낸다 (known-issues #5).
import { EMPHASIS, emphasisMuscles, isStretch } from './catalog.js';
import { profileFor, prescribeForOrder, warmupPlan, heavyEligible, heavyPrescribe, backoffWeight, HEAVY, recoveryRx, RECOVERY, easyRx, bigJump, learnedWarmups } from './coach.js';
import { buildPlan, autoEmphasis, emphasisRest, adjustedSetCount, supportsSlot, replacementCandidates, missingCoreSlots, chooseForSlot, estimateMinutes, CHECK_DEFAULTS, CHECK_KEYS, checkConfirmed } from './plan.js';
import { makeSet, setReps, EFFORT_RIR } from './schema.js';
import { newId, localISODate, roundTo, parseDateLocal, snapW, stepW } from './util.js';
import { plannedPrefatigue, actualOrder, fatigueClass } from './order.js';
import { lastGrip, gripById, gripMuscles } from './grips.js';

export class TransitionError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function need(cond, code, msg) { if (!cond) throw new TransitionError(code, msg); }

function sessionOf(state) {
  need(state.session, 'no_session', '진행 중인 세션이 없습니다.');
  return state.session;
}

export function findEntry(state, uid) {
  const s = sessionOf(state);
  const idx = s.exercises.findIndex((e) => e.uid === uid);
  need(idx >= 0, 'no_entry', '운동을 찾을 수 없습니다.');
  return { entry: s.exercises[idx], idx };
}

// 운동 항목 생성. 프로필 전체를 카탈로그 + prefs 에서 새로 계산한다 (이전 운동에서 계승하지 않음).
// 기록 없는 운동의 첫 무게 찾기 (정책 17절). 무게를 다는 방식만.
const FIND_MODES = ['total', 'per_side', 'plates', 'per_dumbbell', 'machine'];
export const FIND = { up: 1.2, down: 0.9 };
// 워밍업 뒤 휴식 상한. 복합 운동은 원판을 갈아 끼울 시간이 들어 60초로는 모자랐다(10/17 스쿼트 메모, 정책 3절).
const WARMUP_REST = { compound: 120, other: 60 };

// 무게 찾기 중 방금 끝낸 본세트의 느낌. 반환: 질문할 세트 index 또는 -1.
export function findWeightPending(entry) {
  if (!entry?.findWeight) return -1;
  let j = -1;
  entry.sets.forEach((z, i) => { if (z.done && (z.type === 'main' || z.found)) j = i; });
  const z = entry.sets[j];
  return z && z.type === 'main' && typeof z.weight === 'number' && !z.feel ? j : -1;
}

// feel: 'light' → 그 세트를 워밍업으로 돌리고 본세트 하나를 다시 채워, 남은 본세트를 약 20% (최소 한 단계) 올린다. 계속 찾는다.
//       'ok' → 그대로 본세트. 찾기 끝.  'heavy' → 본세트로 두고 남은 본세트를 약 10% (최소 한 단계) 낮춘다. 찾기 끝.
export function setFindFeel(state, uid, setIndex, feel) {
  const { entry } = findEntry(state, uid);
  const z = entry.sets[setIndex];
  need(entry.findWeight && z && z.done && z.type === 'main' && typeof z.weight === 'number', 'no_set', '무게를 찾는 중인 세트가 아닙니다.');
  need(['light', 'ok', 'heavy'].includes(feel), 'bad_feel', feel);
  const u = entry.measure === 'seconds' ? '초' : '회';
  const rest = entry.sets.filter((x) => x.type === 'main' && !x.done && !x.touched);
  z.feel = feel;
  if (feel === 'ok') {
    entry.findWeight = false;
    entry.coach = `${z.weight}kg로 정했습니다. 남은 세트도 이 무게로 하세요.`;
    rest.forEach((x) => { x.weight = z.weight; });
    return entry;
  }
  if (feel === 'heavy') {
    entry.findWeight = false;
    const w = Math.max(entry.start || 0, Math.min(snapW(z.weight * FIND.down, entry, 'floor'), stepW(z.weight, -1, entry)));
    rest.forEach((x) => { x.weight = w; });
    entry.coach = rest.length ? `남은 세트를 ${w}kg로 낮췄습니다. 방금 세트는 본세트로 남깁니다.` : '본세트로 남깁니다. 다음에는 조금 가볍게 시작합니다.';
    return entry;
  }
  // light: 워밍업으로 돌리고(볼륨과 처방에서 빠짐) 본세트 수를 그대로 유지한다.
  const w = Math.max(snapW(z.weight * FIND.up, entry, 'ceil'), stepW(z.weight, 1, entry));
  z.type = 'warmup'; z.found = true;
  rest.forEach((x) => { x.weight = w; });
  const reps = entry.prescription?.reps ?? entry.range[0];
  const lastMain = entry.sets.map((x) => x.type).lastIndexOf('main');
  const add = makeSet('main', w, reps);
  if (lastMain < 0) entry.sets.push(add);
  else entry.sets.splice(lastMain + 1, 0, add);
  entry.coach = `${z.weight}kg는 워밍업으로 돌렸습니다. 다음 세트는 ${w}kg × ${reps}${u}. 2~3${u} 남는 무게면 '적당'을 누르세요.`;
  return entry;
}

// 세션 처방: 가볍게 한 날로 시작했으면 평소 처방을 낮춘다 (정책 16절).
function sessionRx(state, p, pf, grip) {
  const rx = prescribeForOrder(p, state, pf, grip);
  if (state.session?.recovery) return recoveryRx(p, rx);
  return state.session?.intensity === 'light' ? easyRx(p, rx) : rx;
}

export function makeEntry(state, exerciseId, { slot = null, setCount = null, warmupLevel = null, part, minutes } = {}) {
  const p = profileFor(state, exerciseId);
  need(p, 'unknown_exercise', `알 수 없는 운동: ${exerciseId}`);
  const sl = slot || p.role;
  const recovery = !!state.session?.recovery;
  const n = recovery ? Math.min(setCount ?? RECOVERY.sets, RECOVERY.sets) : setCount ?? adjustedSetCount(state, p, part ?? p.part, minutes ?? 60, sl);
  const grip = lastGrip(state, p.id);
  const rx = sessionRx(state, p, null, grip);
  const pattern = recovery ? null : learnedWarmups(state, p.id);
  const level = recovery ? 'none' : pattern ? 'learned' : warmupLevel ?? (p.compound ? 'short' : 'none');
  const entry = {
    uid: newId('x'), exerciseId: p.id, name: p.name, part: p.part, slot: sl, role: p.role,
    ...gripMuscles(p.id, grip, p), ...(grip ? { grip } : {}),
    range: [...p.range], rest: p.rest, restToday: null, increment: p.inc, start: p.start || 0, ...(p.ladder ? { ladder: p.ladder } : {}), loadMode: p.mode,
    unilateral: p.unilateral, compound: p.compound, measure: p.measure, equipment: p.equipment,
    why: p.why, cue: p.cue, warmupLevel: level, ...(pattern ? { warmupPattern: pattern } : {}),
    prescription: rx, coach: '', effort: null, memo: '',
    ...(rx.kind === 'first' && FIND_MODES.includes(p.mode) && p.measure !== 'seconds' ? { findWeight: true } : {}),
    sets: [],
  };
  for (const w of warmupPlan(p, rx.weight, level, pattern)) entry.sets.push(makeSet('warmup', w.weight, w.reps));
  for (let i = 0; i < n; i++) entry.sets.push(makeSet('main', rx.weight, rx.reps));
  return entry;
}

// 무거운 날로 바꾸기: 톱세트 1개(3~5회, RIR 2) + 백오프(약 10% 가볍게, 5~6회). 세트 수는 늘리지 않는다.
// 세트 타입은 'main' 그대로 두어 주간 볼륨 계산은 같고, heavy 표시('top' | 'backoff')로 처방만 분리한다.
export function makeHeavy(state, entry) {
  const p = profileFor(state, entry.exerciseId);
  if (!heavyEligible(p)) return false;
  const rx = heavyPrescribe(p, state);
  const mains = entry.sets.filter((z) => z.type !== 'warmup').length;
  const nBack = Math.max(2, Math.min(3, mains - 1));
  const bw = backoffWeight(rx.weight, p);
  entry.heavy = true;
  entry.warmupLevel = 'heavy';
  entry.prescription = { ...rx, note: `${rx.note} 이어서 백오프 ${nBack}세트${bw !== null ? ` ${bw}kg` : ''} × ${HEAVY.backoff[0]}~${HEAVY.backoff[1]}회.` };
  entry.restToday = Math.max(entry.rest, p.part === 'lower' ? HEAVY.rest : HEAVY.restUpper);
  const top = { ...makeSet('main', rx.weight, rx.reps), heavy: 'top' };
  const backs = Array.from({ length: nBack }, () => ({ ...makeSet('main', bw, HEAVY.backoff[1]), heavy: 'backoff' }));
  const warm = warmupPlan(p, rx.weight, 'heavy').map((w) => makeSet('warmup', w.weight, w.reps));
  entry.sets = [...warm, top, ...backs];
  entry.coach = ['squat', 'horizontal_push'].includes(entry.slot) ? '톱세트 전에 세이프티 바 높이를 확인하세요.' : '';
  return true;
}

function firstCompoundUid(s) {
  return s.exercises.find((e) => e.compound)?.uid || null;
}

// 오늘 컨디션 확인. 고른 항목을 오늘 확인한 것으로 표시한다. 날짜가 바뀌었으면 어제 확인한 값은 기본값으로 되돌린다.
const CHECK_VALUES = {
  energy: ['good', 'normal', 'tired', 'very_tired'], upperDoms: [0, 1, 2, 3], lowerDoms: [0, 1, 2, 3],
  pain: ['none', 'shoulder', 'back', 'knee', 'ankle', 'other'], minutes: [30, 45, 60, 75, 90], intensity: ['light', 'normal', 'strength'],
};
export function setCheck(state, values, { now = new Date() } = {}) {
  const c = state.check;
  const today = localISODate(now);
  if (c.day !== today) {
    Object.assign(c, CHECK_DEFAULTS);
    c.day = today; c.confirmed = [];
  }
  const ok = new Set(checkConfirmed(state, now));
  for (const [k, raw] of Object.entries(values)) {
    need(CHECK_KEYS.includes(k), 'bad_check', `알 수 없는 컨디션 항목: ${k}`);
    const v = typeof CHECK_VALUES[k][0] === 'number' ? Number(raw) : raw;
    need(CHECK_VALUES[k].includes(v), 'bad_check', '컨디션 값을 확인하세요.');
    c[k] = v; ok.add(k);
  }
  c.confirmed = [...ok];
}

// 강조했는데 그 근육 운동을 하나 이하밖에 못 넣었을 때의 안내 (정책 15절).
function emphasisNote(part, id, names = []) {
  if (!id) return '';
  const label = (EMPHASIS[part] || []).find((x) => x.id === id)?.label || '';
  if (!names.length) return `오늘 할 수 있는 ${label} 운동이 없어 구성이 그대로입니다.`;
  return names.length === 1 ? `${label} 운동은 ${names[0]} 하나뿐이라 세트를 늘렸습니다.` : '';
}

// ready: 시작 전 미리보기 상태 (Leap 의 루틴 상세). 타이머는 "시작"이나 첫 세트 완료 때 간다.
// recovery: 가볍게 한 날로 시작 (근육통이 있는 부위, 정책 16절). 무거운 날은 적용하지 않고, 완료 기록은 가벼운 날로 남는다.
export function createSession(state, { part, source = 'manual', date = null, overrideReason = '', home = false, now = new Date(), avoid = null, emphasis, recovery = false }) {
  const c = state.check;
  // emphasis 를 넘기지 않으면(undefined) 이번 주 같은 부위 기록으로 자동 선택, null 이면 강조 없음.
  const auto = emphasis === undefined ? autoEmphasis(state, part, now) : null;
  if (emphasis === undefined) emphasis = auto?.id || null;
  // 코어도 고른 시간을 그대로 쓴다. v9 원본은 코어를 30분으로 잘라, 시간을 늘려도 늘 32분 언저리였다(11/1 메모).
  // 운동은 8종목에서 멈추고, 남는 시간은 스트레칭이 채운다(정책 22절).
  const minutes = c.minutes;
  const emph = emphasisMuscles(part, emphasis).length ? emphasis : null;
  // 강조한 날 반대쪽 덜기 (정책 15절): 가슴 날은 어깨 프레스를 빼고, 반대쪽을 이번 주에 이미 했으면 그쪽을 모두 뺀다.
  const rest = emphasisRest(state, part, emph, now);
  const plan = buildPlan(state, part, minutes, now, { home, avoid, emphasis: emphasisMuscles(part, emph), skipSlots: rest.skipSlots });
  const note = [emphasisNote(part, emph, plan.emphasisHits), rest.note].filter(Boolean).join(' ');
  // 일부러 비운 자리: 강조한 날의 반대쪽(정책 15절)과 허리 통증을 고른 하체 날의 편측, 스쿼트 보조 자리(정책 23절).
  const skipSlots = [...new Set([...rest.skipSlots, ...(plan.skipSlots || [])])];
  state.session = {
    id: newId('s'), part, source, date: date || localISODate(now), minutes, intensity: c.intensity, ready: true,
    startedAt: now.getTime(), estimatedMinutes: plan.estimatedMinutes, note: '', overrideReason,
    tempUnavailable: [], restTimer: null, timer: { running: false, start: null, elapsed: 0 }, home: !!home, emphasis: emph, emphasisWhy: emph && auto ? auto.why : '', emphasisNote: note, lastActivityAt: now.getTime(),
    exercises: [], ...(recovery ? { recovery: true } : {}), ...(skipSlots.length ? { skipSlots } : {}),
    ...(plan.note ? { planNote: plan.note } : {}),
  };
  state.session.exercises = plan.planned.map((x) => makeEntry(state, x.id, { slot: x.slot, setCount: x.sets, warmupLevel: x.warmupLevel, part, minutes }));
  // 근력 중심: 첫 번째로 적용할 수 있는 메인 복합 운동 하나만 무거운 날로.
  if (c.intensity === 'strength' && !recovery) {
    for (const e of state.session.exercises) if (makeHeavy(state, e)) break;
  }
  recalcEstimate(state);
  return state.session;
}

// 순서·세트 수가 바뀌면 각 운동 앞의 같은 근육 세트 수(선행 피로)를 다시 세고,
// 피로 조건(먼저/지친 뒤)이 바뀐 운동만 처방을 다시 계산한다. 손댄 운동과 무거운 날은 그대로 둔다.
// 반환: 처방이 바뀐 항목들.
export function applyOrderContext(state) {
  const s = state.session;
  if (!s) return [];
  const changed = [];
  s.exercises.forEach((e, i) => {
    const pf = plannedPrefatigue(s.exercises, i);
    const cls = fatigueClass(pf);
    const was = e.orderClass;
    e.prefatigue = pf;
    if (was === cls) return;
    e.orderClass = cls;
    if (e.heavy || entryHasUserData(e)) return;
    const prev = e.prescription;
    const rx = represcribe(state, e);
    if (rx && was !== undefined && (prev?.weight !== rx.weight || prev?.reps !== rx.reps)) changed.push(e);
  });
  return changed;
}

// 처방을 다시 계산해 아직 손대지 않은 본세트와 워밍업에 채운다 (순서나 그립이 바뀔 때).
function represcribe(state, e) {
  const p = profileFor(state, e.exerciseId);
  if (!p) return null;
  const rx = sessionRx(state, p, e.prefatigue ?? null, e.grip || null);
  e.prescription = rx;
  for (const z of e.sets) if (z.type === 'main' && !z.done && !z.touched) { z.weight = rx.weight; z.reps = rx.reps; }
  recomputeWarmups(e, p);
  return rx;
}

// 그립 바꾸기. 자극 부위와 처방(같은 그립 기록 기준)이 따라 바뀐다.
// 완료한 세트가 있으면 막는다: 한 운동 기록 안에 두 그립이 섞이면 다음 처방이 틀어진다.
export function setGrip(state, uid, gripId) {
  const { entry } = findEntry(state, uid);
  const g = gripById(entry.exerciseId, gripId);
  need(g, 'unknown_grip', '이 운동에 없는 그립입니다.');
  need(!entry.sets.some((z) => z.done), 'grip_after_done', '이미 완료한 세트가 있어 그립을 바꾸면 기록이 섞입니다. 이 운동을 마친 뒤 다음 세션에서 바꿔 주세요.');
  if (entry.grip === gripId) return entry;
  const p = profileFor(state, entry.exerciseId);
  entry.grip = gripId;
  Object.assign(entry, gripMuscles(entry.exerciseId, gripId, p));
  if (!entry.heavy) represcribe(state, entry);
  recalcEstimate(state);
  return entry;
}

// 미리보기에서 "시작": 시작 시각과 타이머를 지금으로.
// keepStart: 시작을 안 누르고 바로 세트를 끝낸 경우. 세션을 만든 시각을 준비 시작으로 둔다(운동 시간 계산의 준비 시간).
export function beginSession(state, { now = new Date(), keepStart = false } = {}) {
  const s = sessionOf(state);
  if (!s.ready) return s;
  s.ready = false;
  if (!keepStart) s.startedAt = now.getTime();
  s.lastActivityAt = now.getTime();
  s.timer = { running: true, start: now.getTime(), elapsed: 0 };
  return s;
}

// 미리보기에서 "다시 추천": 직전 구성을 피해 다시 짠다. 손댄 기록이 있으면 하지 않는다.
// 반환: 바뀐 운동 수 (0 이면 대신할 운동이 없었다).
export function regenerateSession(state, { now = new Date() } = {}) {
  const s = sessionOf(state);
  need(s.ready && !sessionHasUserData(state), 'started', '이미 시작한 세션은 다시 추천할 수 없습니다. 운동 변경을 쓰세요.');
  const before = s.exercises.map((e) => e.exerciseId);
  createSession(state, { part: s.part, source: s.source, date: s.date, overrideReason: s.overrideReason, home: s.home, now, avoid: new Set(before), emphasis: s.emphasis, recovery: !!s.recovery });
  state.session.emphasisWhy = s.emphasisWhy || '';
  return state.session.exercises.filter((e) => !before.includes(e.exerciseId)).length;
}

// 미리보기에서 "오늘 강조 부위" 칩: 같은 칩을 다시 누르면 해제. 구성을 강조에 맞춰 새로 짠다.
export function setEmphasis(state, id, { now = new Date() } = {}) {
  const s = sessionOf(state);
  need(s.ready && !sessionHasUserData(state), 'started', '이미 시작한 세션은 구성을 다시 짤 수 없습니다. 운동 추가를 쓰세요.');
  const next = s.emphasis === id ? null : id;
  createSession(state, { part: s.part, source: s.source, date: s.date, overrideReason: s.overrideReason, home: s.home, now, emphasis: next, recovery: !!s.recovery });
  return state.session.emphasis;
}

// 오늘 설정 바꾸기 (2026-11-02 사용자 요청): 세션을 버리고 처음부터 다시 만들지 않고, 그 자리에서 고른 조건으로 다시 짠다.
// 컨디션과 시간, 강도는 부르기 전에 setCheck 로 바꿔 둔다(createSession 이 그 값을 읽는다).
// 같은 부위면 출처와 직접 고른 강조를 잇는다. 자동으로 고른 강조(emphasisWhy 가 있음)는 새로 고른다.
// 기록한 세트는 사라지므로, 기록이 있으면 사용자 확인(discard)을 받은 뒤에만 다시 짠다 (known-issues 5).
export function replanSession(state, { part, source = 'manual', date = null, overrideReason = '', home = false, recovery = false, discard = false, now = new Date() }) {
  const s = sessionOf(state);
  need(discard || !sessionHasUserData(state), 'has_data', '기록한 세트가 있어 다시 짜면 그 기록이 사라집니다.');
  const same = part === s.part;
  return createSession(state, {
    part, source: same ? s.source : source, date: date || s.date, overrideReason, home, now, recovery,
    emphasis: same && !s.emphasisWhy ? s.emphasis : undefined,
  });
}

export function recalcEstimate(state) {
  const s = state.session;
  if (!s) return [];
  const changed = applyOrderContext(state);
  const f = firstCompoundUid(s);
  s.estimatedMinutes = Math.round(s.exercises.reduce((a, e) => a + estimateMinutes({ compound: e.compound, rest: e.restToday ?? e.rest, role: e.role, range: e.range, unilateral: e.unilateral, measure: e.measure, part: s.part === 'full' ? e.part || s.part : s.part }, e.sets.filter((z) => z.type !== 'warmup').length, e.uid === f), 0));
  return changed;
}

// 사용자가 손댄(또는 완료한) 흔적이 있는가. 교체·삭제 전 확인 여부 판단용.
export function entryHasUserData(entry) {
  return !!(entry.memo || '').trim() || entry.effort !== null || entry.sets.some((z) => z.done || z.touched);
}

export function sessionHasUserData(state) {
  return !!state.session && state.session.exercises.some(entryHasUserData);
}

function stopRestFor(s, uid) {
  if (s.restTimer?.uid === uid) s.restTimer = null;
}

// 운동 교체 (단일 전이). 정책:
// - 완료 세트 없음: 새 운동 프로필 전체로 교체. 세트 수는 새 운동 기준으로 다시 계산.
// - 일부 완료: 기존 항목은 완료 세트만 남기고, 남은 본세트 수만큼 새 운동 항목을 바로 뒤에 추가.
// - 전부 완료: 교체하지 않는다 (all_done).
export function replaceExercise(state, uid, newExerciseId, { now = new Date() } = {}) {
  const s = sessionOf(state);
  const { entry: old, idx } = findEntry(state, uid);
  const p = profileFor(state, newExerciseId);
  need(p, 'unknown_exercise', '알 수 없는 운동입니다.');
  need(newExerciseId !== old.exerciseId, 'same_exercise', '같은 운동입니다.');
  need(!s.exercises.some((e) => e.uid !== uid && e.exerciseId === newExerciseId), 'duplicate', '이미 오늘 세션에 있는 운동입니다.');
  const slot = supportsSlot(p, old.slot) ? old.slot : p.role;
  const doneCount = old.sets.filter((z) => z.done).length;
  const remainingMain = old.sets.filter((z) => !z.done && z.type !== 'warmup').length;
  need(!(doneCount && remainingMain === 0), 'all_done', '이미 모든 세트를 완료한 운동입니다.');
  stopRestFor(s, uid);
  if (doneCount) {
    old.sets = old.sets.filter((z) => z.done);
    const ne = makeEntry(state, newExerciseId, { slot, setCount: remainingMain, warmupLevel: p.compound ? 'short' : 'none', part: s.part, minutes: s.minutes });
    ne.coach = `${old.name} 대신 남은 ${remainingMain}세트를 이어서 합니다.`;
    s.exercises.splice(idx + 1, 0, ne);
    recalcEstimate(state);
    return ne;
  }
  const isFirst = firstCompoundUid(s) === uid || (p.compound && !s.exercises.slice(0, idx).some((e) => e.compound));
  const level = p.compound ? (isFirst ? 'full' : 'short') : 'none';
  const ne = makeEntry(state, newExerciseId, { slot, warmupLevel: level, part: s.part, minutes: s.minutes });
  if (old.heavy) makeHeavy(state, ne); // 무거운 날 운동을 바꾸면 새 운동도 무거운 날로 (적용 못 하는 운동이면 평소대로)
  s.exercises[idx] = ne;
  recalcEstimate(state);
  return ne;
}

// 기구 사용 불가: 오늘만(또는 persistent 면 설정에 영구 기록) 제외하고 같은 슬롯 후보로 교체.
// 반환: 교체된 새 항목 또는 null (후보 없음 / 이미 모두 완료).
export function markUnavailable(state, uid, { persistent = false, now = new Date() } = {}) {
  const s = sessionOf(state);
  const { entry } = findEntry(state, uid);
  if (persistent) {
    state.settings.unavailableExercises = [...new Set([...(state.settings.unavailableExercises || []), entry.exerciseId])];
  } else if (!s.tempUnavailable.includes(entry.exerciseId)) s.tempUnavailable.push(entry.exerciseId);
  const remaining = entry.sets.filter((z) => !z.done && z.type !== 'warmup').length;
  if (remaining === 0) return null;
  const cand = replacementCandidates(state, entry, now).find((x) => x.sameSlot);
  if (!cand) return null;
  return replaceExercise(state, uid, cand.id, { now });
}

// 세션 운동에서 바꾼 중량 방식과 증량, 눈금(설정의 운동별 기본값)을 카탈로그 프로필에 덮어 워밍업 계산에 쓴다.
function entryProfile(state, entry) {
  const p = profileFor(state, entry.exerciseId) || entry;
  return { ...p, compound: entry.compound, mode: entry.loadMode, inc: entry.increment, ladder: entry.ladder || p.ladder };
}

function recomputeWarmups(entry, p) {
  const firstMain = entry.sets.find((z) => z.type === 'main');
  const untouched = entry.sets.filter((z) => z.type === 'warmup').every((z) => !z.done && !z.touched);
  // 무게 찾기 중에는 자동 워밍업을 만들지 않는다: 가볍게 해 본 세트가 곧 워밍업이다 (정책 17절).
  if (!untouched || !firstMain || entry.findWeight) return;
  const rows = warmupPlan(p, firstMain.weight, entry.warmupLevel, entry.warmupPattern).map((w) => makeSet('warmup', w.weight, w.reps));
  entry.sets = [...rows, ...entry.sets.filter((z) => z.type !== 'warmup')];
}

// 세트 값 수정. 본세트의 중량/반복을 고치면 뒤따르는 미완료·미수정 본세트에도 같은 값을 채운다.
export function editSet(state, uid, setIndex, field, value) {
  const { entry } = findEntry(state, uid);
  const set = entry.sets[setIndex];
  need(set, 'no_set', '세트를 찾을 수 없습니다.');
  need(['weight', 'reps', 'rir', 'leftReps', 'rightReps', 'type'].includes(field), 'bad_field', field);
  if (field === 'type') {
    need(['warmup', 'main', 'backoff'].includes(value), 'bad_type', value);
    set.type = value; set.touched = true;
    return;
  }
  const v = value === null || value === '' ? null : Number(value);
  need(v === null || (Number.isFinite(v) && v >= 0), 'bad_value', '숫자를 확인하세요.');
  set[field] = v;
  set.touched = true;
  if (set.heavy === 'top' && field === 'weight') {
    // 톱세트 무게를 고치면 손대지 않은 백오프는 그 무게의 약 90%로. 반복은 따로 둔다.
    const bw = backoffWeight(v, entry);
    entry.sets.forEach((z) => { if (z.heavy === 'backoff' && !z.done && !z.touched) z.weight = bw; });
    recomputeWarmups(entry, entryProfile(state, entry));
    return;
  }
  if (set.heavy === 'top') return;
  if ((field === 'weight' || field === 'reps') && set.type === 'main') {
    for (let j = setIndex + 1; j < entry.sets.length; j++) {
      const z = entry.sets[j];
      if (z.type === 'main' && !z.done && !z.touched && (z.heavy || null) === (set.heavy || null)) z[field] = v;
    }
    if (field === 'weight' && entry.sets.findIndex((z) => z.type === 'main') === setIndex) recomputeWarmups(entry, entryProfile(state, entry));
  }
}

// 편측 좌우 나누기 토글. 나눌 때는 현재 반복을 양쪽에 복사한다.
export function setSplit(state, uid, setIndex, split) {
  const { entry } = findEntry(state, uid);
  const z = entry.sets[setIndex];
  need(z, 'no_set', '세트를 찾을 수 없습니다.');
  if (split && !z.split) { z.leftReps = z.reps; z.rightReps = z.reps; }
  if (!split && z.split) { z.reps = setReps(z); }
  z.split = !!split;
  z.touched = true;
}

function effectiveRest(entry) {
  return entry.restToday ?? entry.rest;
}

// 세트 완료 토글. 완료 시: 세트 간격 기록, 세션 중 조정(코칭 정책 3절), 휴식 타이머 시작.
export function toggleSetDone(state, uid, setIndex, { now = new Date() } = {}) {
  const s = sessionOf(state);
  const { entry } = findEntry(state, uid);
  const z = entry.sets[setIndex];
  need(z, 'no_set', '세트를 찾을 수 없습니다.');
  const t = now.getTime();
  if (z.done) {
    z.done = false; z.doneAt = null; z.restBefore = null;
    if (s.restTimer?.uid === uid && s.restTimer.setIndex === setIndex) s.restTimer = null;
    return { done: false };
  }
  const prevDone = entry.sets.filter((x) => x.done && x.doneAt).sort((a, b) => b.doneAt - a.doneAt)[0];
  z.restBefore = prevDone ? Math.round((t - prevDone.doneAt) / 1000) : null;
  if (s.ready) beginSession(state, { now, keepStart: true });
  z.done = true; z.doneAt = t;
  s.lastActivityAt = t;
  // 일시정지를 잊어도 세트를 끝내면 운동 중이라는 뜻이니 상단 타이머를 다시 켠다.
  if (s.timer && !s.timer.running) { s.timer.running = true; s.timer.start = t; }
  if (z.type === 'main') coachAfterSet(entry, setIndex);
  // 워밍업 뒤에는 짧게 (WARMUP_REST: 복합 운동은 120초, 그 밖은 60초 이하)
  s.restTimer ={ uid, setIndex, startedAt: t, seconds: z.type === 'warmup' ? Math.min(entry.compound ? WARMUP_REST.compound : WARMUP_REST.other, effectiveRest(entry)) : effectiveRest(entry) };
  return { done: true };
}

function coachAfterSet(entry, j) {
  const z = entry.sets[j];
  const reps = setReps(z);
  if (entry.heavy && z.heavy) return coachHeavy(entry, j, reps);
  const [lo, hi] = entry.range;
  const u = entry.measure === 'seconds' ? '초' : '회';
  if (reps === null) { entry.coach = ''; return; }
  const assist = entry.loadMode === 'assist';
  const mains = entry.sets.filter((x) => x.type === 'main');
  const prev = mains.slice(0, mains.indexOf(z)).reverse().find((x) => x.done);
  const prevReps = prev ? setReps(prev) : null;
  const drop = prevReps ? (prevReps - reps) / prevReps : 0;
  const rest = effectiveRest(entry);
  if (reps < lo) {
    const next = entry.sets.slice(j + 1).filter((x) => x.type === 'main' && !x.done && !x.touched);
    let msg = `목표 하한(${lo}${u}) 미만.`;
    const w = entry.increment > 0 && z.weight !== null && next.length
      ? (assist ? roundTo(z.weight + entry.increment, entry.increment) : Math.max(entry.start || 0, stepW(z.weight, -1, entry)))
      : null;
    if (w !== null && w !== z.weight) {
      next.forEach((x) => { x.weight = w; });
      msg += ` 남은 세트를 ${w}kg${assist ? ' 보조' : ''}로 조정했습니다.`;
    }
    entry.restToday = Math.min(300, rest + 30);
    entry.coach = `${msg} 오늘 휴식 ${entry.restToday}초.`;
    return;
  }
  if (drop >= 0.2) {
    entry.restToday = Math.min(300, rest + 30);
    entry.coach = `반복이 ${Math.round(drop * 100)}% 줄었습니다. 무게는 그대로, 오늘 휴식만 ${entry.restToday}초로 늘립니다.`;
    return;
  }
  if (reps >= hi + 2 && entry.increment > 0 && z.weight !== null) {
    const jump = assist ? null : bigJump(z.weight, entry);
    entry.coach = jump
      ? `상한보다 ${reps - hi}${u} 더 했습니다. 다음 무게 ${jump}kg는 차이가 커서, 같은 무게로 반복을 늘려 가세요.`
      : `상한보다 ${reps - hi}${u} 더 했습니다. 다음 세트는 ${assist ? '보조를 줄여도' : `${stepW(z.weight, 1, entry)}kg로 올려도`} 좋습니다.`;
    return;
  }
  entry.coach = '좋습니다. 같은 무게로 이어가세요.';
}

// 무거운 날 코칭: 톱세트 결과로 백오프 무게를 다시 잡는다. 백오프가 5회 아래로 떨어지면 한 단계 낮춘다.
function coachHeavy(entry, j, reps) {
  const z = entry.sets[j];
  if (reps === null) { entry.coach = ''; return; }
  const rest = entry.sets.slice(j + 1).filter((x) => x.heavy === 'backoff' && !x.done && !x.touched);
  if (z.heavy === 'top') {
    const pct = reps < HEAVY.top[0] ? 0.85 : HEAVY.backoffPct;
    const bw = backoffWeight(z.weight, entry, pct);
    if (bw !== null) rest.forEach((x) => { x.weight = bw; });
    entry.coach = reps < HEAVY.top[0]
      ? `톱세트가 ${reps}회로 무거웠습니다. 백오프는 ${bw ?? '-'}kg로 낮춰 ${HEAVY.backoff[0]}~${HEAVY.backoff[1]}회. 몇 회 더 할 수 있었는지 아래에서 골라 주세요.`
      : `톱세트 ${z.weight ?? '-'}kg × ${reps}회. 몇 회 더 할 수 있었는지 아래에서 골라 주세요. 백오프는 ${bw ?? '-'}kg × ${HEAVY.backoff[0]}~${HEAVY.backoff[1]}회.`;
    return;
  }
  if (reps < HEAVY.backoff[0] && z.weight !== null && rest.length) {
    const w = Math.max(entry.start || 0, stepW(z.weight, -1, entry, 2.5));
    rest.forEach((x) => { x.weight = w; });
    entry.coach = `백오프가 ${HEAVY.backoff[0]}회 아래입니다. 남은 백오프를 ${w}kg로 낮췄습니다.`;
    return;
  }
  entry.coach = '좋습니다. 같은 무게로 이어가세요.';
}

// 버티기 타이머 결과 기록. result: { secs } 또는 좌우 { left, right } (초). 좌우가 같으면 한 값으로 적는다.
// 직접 고친 값으로 보고(touched) 다음 세트로 퍼뜨리지 않는다. 완료 처리는 ✓ 과 같은 전이를 거친다.
export function recordHold(state, uid, setIndex, result, { now = new Date() } = {}) {
  const { entry } = findEntry(state, uid);
  const z = entry.sets[setIndex];
  need(z && z.type !== 'warmup', 'no_set', '세트를 찾을 수 없습니다.');
  const r = (x) => (Number.isFinite(x) ? Math.max(0, Math.round(x)) : null);
  if (result.left !== undefined || result.right !== undefined) {
    const L = r(result.left), R = r(result.right);
    if (L === R) { z.split = false; z.reps = L; z.leftReps = null; z.rightReps = null; }
    else { z.split = true; z.leftReps = L; z.rightReps = R; z.reps = null; }
  } else { z.split = false; z.reps = r(result.secs); }
  z.touched = true;
  if (!z.done) toggleSetDone(state, uid, setIndex, { now });
  return entry;
}

// 운동 느낌 (운동당 한 번). 마지막 완료 본세트에 RIR 이 비어 있으면 대표값을 채운다.
export function setEffort(state, uid, effort) {
  const { entry } = findEntry(state, uid);
  need(effort === null || EFFORT_RIR[effort] !== undefined, 'bad_effort', effort);
  entry.effort = effort;
  const lastMain = [...entry.sets].reverse().find((z) => z.type === 'main' && z.done);
  if (lastMain && effort && lastMain.rir === null) lastMain.rir = EFFORT_RIR[effort];
}

export function changeSetCount(state, uid, delta) {
  const { entry } = findEntry(state, uid);
  const mains = entry.sets.filter((z) => z.type !== 'warmup');
  if (delta > 0) {
    need(mains.length < 8, 'too_many', '세트는 최대 8개입니다.');
    const tpl = [...entry.sets].reverse().find((z) => z.type === 'main');
    entry.sets.push(makeSet('main', tpl?.weight ?? entry.prescription?.weight ?? null, tpl?.reps ?? entry.prescription?.reps ?? null));
  } else {
    need(mains.length > 1, 'too_few', '세트는 최소 1개입니다.');
    let k = -1;
    for (let i = entry.sets.length - 1; i >= 0; i--) {
      const z = entry.sets[i];
      if (z.type !== 'warmup' && !z.done && !z.touched) { k = i; break; }
    }
    need(k >= 0, 'all_recorded', '지울 수 있는 빈 세트가 없습니다.');
    entry.sets.splice(k, 1);
  }
  recalcEstimate(state);
}

// 세트 줄 하나를 지운다(스와이프 삭제, 10/19 메모). 기록한 세트도 지울 수 있고, 되돌리기는 restoreSet 으로 한다.
// 본세트가 하나뿐이면 지우지 않는다: 운동을 빼는 일은 운동 메뉴의 운동 빼기가 맡는다.
export function deleteSet(state, uid, setIndex) {
  const s = sessionOf(state);
  const { entry } = findEntry(state, uid);
  const z = entry.sets[setIndex];
  need(z, 'no_set', '세트를 찾지 못했습니다.');
  need(z.type === 'warmup' || entry.sets.filter((x) => x.type !== 'warmup').length > 1, 'last_set', '마지막 세트는 지울 수 없습니다. 운동을 빼려면 운동 메뉴를 쓰세요.');
  entry.sets.splice(setIndex, 1);
  const rt = s.restTimer;
  if (rt?.uid === uid) {
    if (rt.setIndex === setIndex) s.restTimer = null;
    else if (rt.setIndex > setIndex) rt.setIndex--;
  }
  recalcEstimate(state);
  return { uid, setIndex, set: z };
}

export function restoreSet(state, { uid, setIndex, set }) {
  const { entry } = findEntry(state, uid);
  const i = Math.min(Math.max(0, setIndex), entry.sets.length);
  entry.sets.splice(i, 0, set);
  const rt = sessionOf(state).restTimer;
  if (rt?.uid === uid && rt.setIndex >= i) rt.setIndex++;
  recalcEstimate(state);
}

export function moveExercise(state, uid, toIndex) {
  const s = sessionOf(state);
  const { idx } = findEntry(state, uid);
  const to = Math.max(0, Math.min(s.exercises.length - 1, toIndex));
  const [e] = s.exercises.splice(idx, 1);
  s.exercises.splice(to, 0, e);
  return recalcEstimate(state);
}

export function removeExercise(state, uid) {
  const s = sessionOf(state);
  const { idx } = findEntry(state, uid);
  stopRestFor(s, uid);
  s.exercises.splice(idx, 1);
  recalcEstimate(state);
}

export function addExercise(state, exerciseId, { now = new Date() } = {}) {
  const s = sessionOf(state);
  need(!s.exercises.some((e) => e.exerciseId === exerciseId), 'duplicate', '이미 오늘 세션에 있는 운동입니다.');
  const p = profileFor(state, exerciseId);
  need(p, 'unknown_exercise', '알 수 없는 운동입니다.');
  const e = makeEntry(state, exerciseId, { setCount: 2, warmupLevel: p.compound && !s.exercises.some((x) => x.compound) ? 'full' : p.compound ? 'short' : 'none', part: s.part, minutes: s.minutes });
  s.exercises.push(e);
  recalcEstimate(state);
  return e;
}

// 직접 추가 운동은 기구 이름을 묻지 않는다. 맨몸이 아니면 헬스장 기구('gym')로 두어 집 운동에서 뺀다 (10/27, 암 풀 다운이 '장비 불필요'로 저장됐던 일).
export function customEquipment(mode) { return mode === 'bodyweight' ? 'none' : 'gym'; }

// 사용자 운동 정의를 만든다 (세션과 무관). def: { name, part, role, mode, inc, range, rest, unilateral, primary, compound, measure }
export function createCustomExercise(state, def) {
  const name = String(def.name || '').trim();
  need(name, 'no_name', '운동 이름을 입력하세요.');
  const id = `custom:${name.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)}:${Date.now().toString(36)}`;
  const lo = Math.max(1, Number(def.range?.[0]) || 8), hi = Math.max(lo, Number(def.range?.[1]) || 12);
  const x = {
    id, name, part: def.part, role: def.role, primary: def.primary || [], secondary: def.secondary || [],
    sets: 3, range: [lo, hi], rest: Math.max(30, Number(def.rest) || 90), inc: Math.max(0, Number(def.inc) || 0),
    mode: def.mode || 'machine', priority: 50, equipment: customEquipment(def.mode), compound: !!def.compound, unilateral: !!def.unilateral,
    measure: def.measure === 'seconds' ? 'seconds' : 'reps', why: '사용자 직접 추가 운동',
  };
  state.customExercises.push(x);
  return x;
}

// 오늘 휴식 조정 (세션 한정). 타이머가 돌고 있으면 그 타이머만, 아니면 이 운동의 오늘 휴식값.
export function adjustRest(state, uid, delta) {
  const s = sessionOf(state);
  const { entry } = findEntry(state, uid);
  if (s.restTimer?.uid === uid) {
    s.restTimer.seconds = Math.max(0, s.restTimer.seconds + delta);
    return { target: 'timer', seconds: s.restTimer.seconds };
  }
  entry.restToday = Math.max(30, Math.min(600, effectiveRest(entry) + delta));
  recalcEstimate(state);
  return { target: 'today', seconds: entry.restToday };
}

export function stopRest(state) {
  if (state.session) state.session.restTimer = null;
}

// 명시적 사용자 선호 저장 (설정 화면 전용). 현재 세션의 같은 운동 항목에도 즉시 반영한다.
// 설정 시트는 모든 칸을 함께 넘기므로 지금 값과 같은 칸은 건드리지 않고, 기본값(카탈로그와 목표)으로 되돌린 칸은 선호에서 지운다.
// 바꾸지 않은 칸까지 저장하면 그 운동만 목표를 바꿔도 예전 값에 묶인다(11/23 스미스 스쿼트가 근지구력에서도 8~10회, 휴식 180초였다).
const PREF_FIELD = { loadMode: 'mode', increment: 'inc', rest: 'rest', range: 'range', unilateral: 'unilateral' };
export function setPref(state, exerciseId, patch) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const shown = profileFor(state, exerciseId);
  const def = profileFor({ ...state, prefs: { ...state.prefs, [exerciseId]: {} } }, exerciseId);
  const cur = { ...(state.prefs[exerciseId] || {}) };
  const changed = {};
  for (const [k, v] of Object.entries(patch)) {
    need(k in PREF_FIELD, 'bad_pref', k);
    if (shown && same(shown[PREF_FIELD[k]], v)) continue;
    changed[k] = v;
    if (def && same(def[PREF_FIELD[k]], v)) delete cur[k]; else cur[k] = v;
  }
  if (Object.keys(cur).length) state.prefs[exerciseId] = cur; else delete state.prefs[exerciseId];
  for (const e of state.session?.exercises || []) {
    if (e.exerciseId !== exerciseId) continue;
    if ('loadMode' in changed) {
      e.loadMode = changed.loadMode;
      const ladder = profileFor(state, exerciseId)?.ladder;
      if (ladder) e.ladder = ladder; else delete e.ladder;
    }
    if ('increment' in changed) e.increment = Number(changed.increment) || 0;
    if ('rest' in changed) e.rest = Number(changed.rest) || e.rest;
    if ('range' in changed) e.range = [...changed.range];
    if ('unilateral' in changed) e.unilateral = !!changed.unilateral;
  }
  recalcEstimate(state);
}

export function setSessionDate(state, date) {
  const s = sessionOf(state);
  need(parseDateLocal(date), 'bad_date', '날짜 형식이 올바르지 않습니다.');
  s.date = date;
}

export function setMemo(state, uid, memo) { findEntry(state, uid).entry.memo = String(memo ?? ''); }
export function setSessionNote(state, note) { sessionOf(state).note = String(note ?? ''); }

export function repairSession(state, { now = new Date() } = {}) {
  const s = sessionOf(state);
  const used = new Set(s.exercises.map((e) => e.exerciseId));
  let added = 0;
  for (const slot of missingCoreSlots(state)) {
    const p = chooseForSlot(state, s.part, slot, used, now, { home: !!s.home });
    if (!p) continue;
    s.exercises.push(makeEntry(state, p.id, { slot, setCount: 2, warmupLevel: p.compound ? 'short' : 'none', part: s.part, minutes: s.minutes }));
    used.add(p.id);
    added++;
  }
  recalcEstimate(state);
  return added;
}

export function timerSeconds(timer, now = Date.now()) {
  if (!timer) return 0;
  return (timer.elapsed || 0) + (timer.running && timer.start ? Math.floor((now - timer.start) / 1000) : 0);
}

export function toggleSessionTimer(state, { now = new Date() } = {}) {
  const s = sessionOf(state);
  if (s.ready) { beginSession(state, { now }); return; }
  const t = s.timer;
  if (t.running) { t.elapsed = timerSeconds(t, now.getTime()); t.running = false; t.start = null; }
  else { t.running = true; t.start = now.getTime(); }
}

// 스트레칭은 세트로 세지 않는다(정책 22절). 세면 코어 주간 세트와 부위 추천이 부풀려진다.
export function countWorkSets(session) {
  return session.exercises.filter((e) => !isStretch(e)).reduce((a, e) => a + e.sets.filter((z) => z.done && z.type === 'main').length, 0);
}

function performanceScore(session) {
  const vals = [];
  for (const e of session.exercises.filter((x) => !isStretch(x))) {
    for (const z of e.sets.filter((x) => x.done && x.type === 'main')) {
      const r = setReps(z);
      if (r === null) continue;
      let v = r >= e.range[0] && r <= e.range[1] ? 1 : r < e.range[0] ? 0.6 : 0.9;
      if (z.rir !== null) { if (z.rir >= 1 && z.rir <= 3) v += 0.15; else if (z.rir <= 0) v -= 0.15; }
      vals.push(v);
    }
  }
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

// 세션 종료. 완료 세트만 기록에 넣는다. 0세트 확인은 호출 전에 UI 에서 받는다.
// 운동 시간: 타이머 대신 실제 활동 흔적으로 계산한다 (종료를 잊어도 70시간이 찍히지 않게).
// 완료 시각이 있으면 첫 ✓ 앞 준비 시간(최대 5분) + 첫 ✓ ~ 마지막 ✓ + 마지막 세트 1분.
// 시각이 없으면(한 줄 입력이나 계획대로 완료) 타이머 값을 쓰되 예상 시간의 2배를 넘으면 모름(null).
export function activeDurationSec(s, now = new Date()) {
  const ts = s.exercises.flatMap((e) => e.sets.filter((z) => z.done && z.doneAt).map((z) => z.doneAt));
  if (ts.length) {
    const first = Math.min(...ts), last = Math.max(...ts);
    const prep = Math.min(5 * 60000, Math.max(0, first - (s.startedAt || first)));
    return Math.round((last - first + prep + 60000) / 1000);
  }
  const t = timerSeconds(s.timer, now.getTime());
  const cap = Math.max(30, s.estimatedMinutes || 60) * 2 * 60;
  return t > 0 && t <= cap ? t : null;
}

// 마지막 활동 후 오래 방치된 세션이면 요약을 돌려준다 (앱을 열 때 "저장할까요?"를 묻는 데 쓴다).
export const STALE_MINUTES = 90;
export function staleSessionInfo(state, now = new Date()) {
  const s = state.session;
  if (!s) return null;
  const doneTs = s.exercises.flatMap((e) => e.sets.filter((z) => z.doneAt).map((z) => z.doneAt));
  const last = Math.max(s.lastActivityAt || 0, s.startedAt || 0, ...doneTs);
  const idleMin = Math.floor((now.getTime() - last) / 60000);
  if (idleMin < STALE_MINUTES) return null;
  return { idleMin, lastAt: last, workSets: countWorkSets(s), part: s.part, date: s.date };
}

// 남은 세트를 지금 채워진 값(처방)대로 완료 처리 (운동 뒤 몰아서 기록할 때). 완료 시각은 모름(null).
export function completeRemaining(state, uid = null, { now = new Date() } = {}) {
  const s = sessionOf(state);
  const targets = uid ? [findEntry(state, uid).entry] : s.exercises;
  let n = 0;
  for (const e of targets) {
    for (const z of e.sets) {
      if (z.done) continue;
      if (z.type !== 'warmup' && setReps(z) === null) continue;
      z.done = true; z.doneAt = null; n++;
    }
  }
  // 실시간으로 기록하던 운동의 마지막 한 세트를 이 버튼으로 끝낸 경우는 지금 끝낸 것으로 본다
  // (완료 시각이 없으면 운동 시간과 세트 간 휴식 기록에서 빠진다).
  if (uid && n === 1) {
    const e = targets[0];
    const z = e.sets.find((x) => x.done && x.doneAt === null);
    const prev = e.sets.filter((x) => x.done && x.doneAt).sort((a, b) => b.doneAt - a.doneAt)[0];
    if (z && prev) { z.doneAt = now.getTime(); z.restBefore = Math.round((z.doneAt - prev.doneAt) / 1000); }
  }
  if (s.restTimer && (!uid || s.restTimer.uid === uid)) s.restTimer = null;
  s.lastActivityAt = now.getTime();
  return n;
}

export function setHistoryDuration(state, historyId, minutes) {
  const h = state.history.find((x) => x.id === historyId);
  need(h, 'no_history', '기록을 찾을 수 없습니다.');
  const m = minutes === null || minutes === '' ? null : Number(minutes);
  need(m === null || (Number.isFinite(m) && m >= 0 && m <= 600), 'bad_duration', '운동 시간(분)을 확인하세요.');
  h.durationSec = m === null ? null : Math.round(m * 60);
}

// 그날 시작 전 확인에서 피곤함(매우 피곤함 포함)을 고르고 통증은 없다고 한 세션. 세트 중간에 낮춘 무게를
// 다음 처방에 그대로 쓰지 않는다(정책 2절, 12/3 사용자 결정). 통증을 골랐으면 아파서 낮춘 것일 수 있어 표시하지 않는다.
function tiredDay(state, s) {
  const c = state.check || {};
  const ok = c.day === s.date && Array.isArray(c.confirmed) ? c.confirmed : [];
  return ok.includes('energy') && ['tired', 'very_tired'].includes(c.energy) && (!ok.includes('pain') || c.pain === 'none');
}

// 그날 시작 전 확인에서 고른 통증(어깨, 허리, 무릎 등). 세션 기록에 남겨 통증 날의 계획과 결과를 나중에 가를 수 있게 한다.
// 허리 통증 다섯 번(10/29~12/3)을 조사할 때 그날 확인을 기록에서 하나도 알 수 없었다(정책 23절, known-issues 71).
function dayPain(state, s) {
  const c = state.check || {};
  const ok = c.day === s.date && Array.isArray(c.confirmed) ? c.confirmed : [];
  return ok.includes('pain') && c.pain && c.pain !== 'none' ? c.pain : null;
}

// light: 가볍게 한 날로 저장 (다음 처방에 쓰지 않음, 정책 16절).
// lightExercises: 이 운동들만 가볍게 표시하고 나머지는 평소 기록으로 남긴다(후반에 무게를 낮춘 날).
export function finishSession(state, { now = new Date(), light = false, lightExercises = null } = {}) {
  const s = sessionOf(state);
  const tired = tiredDay(state, s);
  const pain = dayPain(state, s);
  if (s.recovery) { light = true; lightExercises = null; }
  if (lightExercises?.length) light = true;
  // 강도 가볍게로 낮춘 무게를 그대로 했으면 그 운동은 가벼운 기록이다. 평소 무게로 올려서 했으면 실력 기록이다.
  const easyDay = (e) => e.prescription?.kind === 'easy' && Math.max(...e.sets.filter((z) => z.done && z.type === 'main' && z.weight !== null).map((z) => z.weight), -Infinity) < e.prescription.usual;
  const lightOf = (e) => (light && (!lightExercises?.length || lightExercises.includes(e.exerciseId))) || easyDay(e);
  const duration = activeDurationSec(s, now);
  const work = countWorkSets(s);
  const ord = actualOrder(s.exercises.map((e) => ({ key: e.uid, primary: e.primary, secondary: e.secondary, sets: e.sets })));
  // 전신 세션의 운동 기록은 운동마다 원래 부위로 남긴다. 부위별 처방 로테이션, 주간 세트, 지난 날짜가 그 기록을 읽는다(정책 25절).
  const partOf = (e) => (s.part === 'full' ? e.part || profileFor(state, e.exerciseId)?.part || 'push' : s.part);
  for (const e of s.exercises) {
    const done = e.sets.filter((z) => z.done);
    if (!done.length) continue;
    const o = ord.get(e.uid);
    state.performance.push({
      sessionId: s.id, date: s.date, part: partOf(e), exerciseId: e.exerciseId, name: e.name, slot: e.slot,
      loadMode: e.loadMode, increment: e.increment, measure: e.measure, unilateral: e.unilateral,
      range: [...e.range], primary: [...e.primary], secondary: [...e.secondary],
      sets: structuredClone(done), effort: e.effort, memo: e.memo,
      ...(e.heavy ? { heavy: true } : {}),
      ...(lightOf(e) ? { light: true } : {}),
      ...(tired ? { tired: true } : {}),
      ...(e.grip ? { grip: e.grip } : {}),
      ...(o ? { order: o.order, prefatigue: o.prefatigue } : {}),
    });
  }
  const summary = { light, part: s.part, date: s.date, workSets: work, durationSec: duration, exercises: s.exercises.filter((e) => e.sets.some((z) => z.done)).map((e) => ({ name: e.name, sets: e.sets.filter((z) => z.done && z.type === 'main').map((z) => ({ weight: z.weight, reps: setReps(z) })) })) };
  state.history.push({
    id: s.id, date: s.date, part: s.part, source: s.source, workSets: work, durationSec: duration,
    note: s.note, overrideReason: s.overrideReason || '', performanceScore: performanceScore(s), volumeUnknown: false, emphasis: s.emphasis || null,
    ...(light ? { light: true } : {}),
    ...(tired ? { tired: true } : {}),
    ...(pain ? { pain } : {}),
  });
  state.session = null;
  return summary;
}

export function discardSession(state) { state.session = null; }

// ---- 이력 편집 ----

export function updateHistoryDate(state, historyId, date) {
  const h = state.history.find((x) => x.id === historyId);
  need(h, 'no_history', '기록을 찾을 수 없습니다.');
  need(parseDateLocal(date), 'bad_date', '날짜 형식이 올바르지 않습니다.');
  h.date = date;
  state.performance.forEach((p) => { if (p.sessionId === historyId) p.date = date; });
}

export function updateHistoryPart(state, historyId, part) {
  const h = state.history.find((x) => x.id === historyId);
  need(h, 'no_history', '기록을 찾을 수 없습니다.');
  need(['push', 'pull', 'lower', 'core', 'full'].includes(part), 'bad_part', part);
  h.part = part;
  if (h.emphasis) h.emphasis = validEmphasis(part, h.emphasis);
  // 전신으로 바꾸면 운동 기록은 운동마다 원래 부위로 돌린다(정책 25절). 다른 부위로 바꾸면 지금처럼 모두 그 부위로.
  const partOf = (p) => (part === 'full' ? profileFor(state, p.exerciseId)?.part || p.part : part);
  state.performance.forEach((p) => { if (p.sessionId === historyId) p.part = partOf(p); });
}

// 지난 기록을 가볍게 한 날로 표시하거나 푼다. 그 세션의 운동 기록에도 같이 적어 처방이 건너뛰게 한다.
export function setHistoryLight(state, historyId, light) {
  const h = state.history.find((x) => x.id === historyId);
  need(h, 'no_history', '기록을 찾을 수 없습니다.');
  const mark = (x) => { if (light) x.light = true; else delete x.light; };
  mark(h);
  state.performance.forEach((p) => { if (p.sessionId === historyId) mark(p); });
}

export function deleteHistory(state, historyId) {
  need(state.history.some((x) => x.id === historyId), 'no_history', '기록을 찾을 수 없습니다.');
  state.history = state.history.filter((x) => x.id !== historyId);
  state.performance = state.performance.filter((p) => p.sessionId !== historyId);
}

// PT 기록. parts 가 여러 개면(혼합) 세트 수를 나눠 기록한다.
// emphasis: 부위 → 주로 한 강조 id (예: { push: 'shoulder' }). 근육별 주간 세트와 다음 강조 번갈이에 쓴다.
export function logPT(state, { date, parts, sets = null, note = '', emphasis = {} }) {
  need(parseDateLocal(date), 'bad_date', '날짜 형식이 올바르지 않습니다.');
  const ps = [...new Set((parts || []).filter((x) => ['push', 'pull', 'lower', 'core'].includes(x)))];
  need(ps.length, 'no_part', '부위를 하나 이상 고르세요.');
  const n = sets === null || sets === '' ? null : Number(sets);
  need(n === null || (Number.isFinite(n) && n >= 0 && n <= 60), 'bad_sets', '세트 수를 확인하세요.');
  const base = newId('pt');
  ps.forEach((part, i) => state.history.push({
    id: ps.length > 1 ? `${base}_${i}` : base, date, part, source: 'pt',
    workSets: n === null ? 0 : Math.round(n / ps.length), durationSec: null, note, overrideReason: '', performanceScore: null, volumeUnknown: n === null,
    emphasis: validEmphasis(part, emphasis?.[part]),
  }));
}

function validEmphasis(part, id) {
  return (EMPHASIS[part] || []).some((x) => x.id === id) ? id : null;
}

// 지난 기록의 강조 부위를 고친다 (PT 기록 수정). 그 부위에 없는 강조는 지운다.
export function setHistoryEmphasis(state, historyId, id) {
  const h = state.history.find((x) => x.id === historyId);
  need(h, 'no_history', '기록을 찾을 수 없습니다.');
  h.emphasis = validEmphasis(h.part, id);
}
