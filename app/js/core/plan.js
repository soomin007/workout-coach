// 부위 추천과 세션 계획. v9 규칙을 옮기되 전역 상태 대신 state 와 now 를 인자로 받는다.
import { DB, EMPHASIS, EMPHASIS_ALTERNATE, EMPHASIS_REST, PART_LABEL, CORE_SLOTS, OPTIONAL_SLOTS, EMPHASIS_SLOTS, SECOND_SLOTS, SESSION_ORDER, SLOT_COMPAT, MUSCLE_BUDGET, PART_MUSCLES, FULL_PARTS, catalogById, hasEquipment, emphasisMuscles, STRETCH_PARTS, isStretch } from './catalog.js';
import { HOLD } from './hold.js';
import { profileFor } from './coach.js';
import { parseDateLocal, endOfDay, localISODate } from './util.js';

export const POLICY = {
  initialWeeklyBudget: { push: 10, pull: 12, lower: 12 },
  minGapHours: 36,
  secondarySetCredit: 0.5,
  // 보조 종목 로테이션: 지난 같은 부위 세션에 했던 보조 종목은 이만큼 감점해, 비슷한 후보끼리 번갈아 나오게 한다.
  // 메인(핵심 슬롯)은 진행을 추적해야 하므로 돌리지 않는다 (Kassiano 2022: 체계적 변화는 이득, 잦은 무작위 교체는 손해).
  accessoryRepeatPenalty: 1.5,
  // PT 에서 강조를 고르면 세트의 이만큼을 강조 근육 몫으로 친다. 같은 강조로 앱이 짜는 세션을 재 보니
  // 강조 근육 몫이 0.16~0.71, 중앙값 0.48 이었다 (2026-10-26 실기록, 60분).
  ptEmphasisShare: 0.5,
  // 근육을 지키는 데 드는 주간 세트: 예산(MUSCLE_BUDGET)의 이만큼. 강조한 날 반대쪽을 뺄지 정할 때 쓴다(정책 15절).
  // Bickel 2011: 젊은 성인은 주 1회, 원래 양의 3분의 1(9분의 1도)로 32주 동안 근육 크기를 지켰다. RP 는 가슴 유지를 주 1회 4세트 안팎으로 본다.
  maintenanceShare: 1 / 3,
};

const DAY = 86400000;

function inWindow(dateStr, now, days) {
  const d = parseDateLocal(dateStr);
  return !!d && d.getTime() >= now.getTime() - days * DAY && d.getTime() <= endOfDay(now);
}

// 운동 하나가 근육마다 준 세트 (직접 1.0, 간접 0.5). x 는 운동 기록이나 PT 운동, sets 는 센 세트 수.
function creditMuscles(out, x, sets) {
  const prof = x.exerciseId ? catalogById(x.exerciseId) : null;
  const primary = Array.isArray(x.primary) ? x.primary : prof?.primary || [];
  const secondary = Array.isArray(x.secondary) ? x.secondary : prof?.secondary || [];
  for (const m of primary) out[m] = (out[m] || 0) + sets;
  for (const m of secondary) out[m] = (out[m] || 0) + sets * POLICY.secondarySetCredit;
  return out;
}

const mainSetCount = (p) => (p.sets || []).filter((x) => x.done && x.type === 'main').length;

export function muscleSets(state, muscle, now = new Date()) {
  let n = 0;
  for (const p of state.performance || []) {
    if (inWindow(p.date, now, 7)) n += creditMuscles({}, p, mainSetCount(p))[muscle] || 0;
  }
  for (const h of state.history || []) {
    if (h.source === 'pt' && inWindow(h.date, now, 7)) n += ptMuscleSets(state, h)[muscle] || 0;
  }
  return Math.round(n * 10) / 10;
}

// 그 부위를 직접 한 최근 세션 5번. PT, 세트 수 모름, 가볍게 한 날은 평소 양이 아니라서 뺀다.
function directSessions(state, part) {
  return state.history.filter((h) => h.part === part && h.source !== 'pt' && !h.volumeUnknown && !h.light && +h.workSets > 0)
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
}

// 직접 한 같은 부위 세션에서 근육마다 받은 세트의 비율. 기록이 없으면 고르게.
function partMuscleRatio(state, part) {
  const ms = PART_MUSCLES[part] || [];
  const ids = new Set(directSessions(state, part).map((h) => h.id));
  const got = {};
  for (const p of state.performance || []) if (ids.has(p.sessionId)) creditMuscles(got, p, mainSetCount(p));
  const sum = ms.reduce((a, m) => a + (got[m] || 0), 0);
  return Object.fromEntries(ms.map((m) => [m, sum ? (got[m] || 0) / sum : 1 / ms.length]));
}

// PT 한 번이 근육마다 준 세트 (정책 18절). 메모에서 옮겨 적은 운동(ptExercises)이 있으면 그대로 센다.
// 없으면 그 부위 세트 수(모르면 중앙값)를 평소 같은 부위 세션의 근육 비율로 나누고,
// 강조를 골랐으면 그 몫(ptEmphasisShare)을 강조 근육에 먼저 준다.
export function ptMuscleSets(state, h) {
  const out = {};
  if (Array.isArray(h.ptExercises) && h.ptExercises.length) {
    for (const x of h.ptExercises) creditMuscles(out, x, (x.sets || []).length);
    return out;
  }
  const ms = PART_MUSCLES[h.part] || [];
  const total = h.volumeUnknown ? typicalSets(state, h.part) : +h.workSets || 0;
  if (!ms.length || !total) return out;
  const ratio = partMuscleRatio(state, h.part);
  const emph = emphasisMuscles(h.part, h.emphasis).filter((m) => ms.includes(m));
  if (!emph.length) {
    for (const m of ms) out[m] = total * ratio[m];
    return out;
  }
  const rest = ms.filter((m) => !emph.includes(m));
  const restRatio = rest.reduce((a, m) => a + ratio[m], 0);
  for (const m of emph) out[m] = (total * POLICY.ptEmphasisShare) / emph.length;
  for (const m of rest) out[m] = total * (1 - POLICY.ptEmphasisShare) * (restRatio ? ratio[m] / restRatio : 1 / rest.length);
  return out;
}

// extra: 오늘 계획에 이미 들어간 세트 (근육 → 세트 수). 같은 자극을 겹쳐 고르지 않게 한다.
function muscleNeed(state, m, now, extra = null) {
  const b = MUSCLE_BUDGET[m] || 8;
  return Math.max(-1, Math.min(1.5, (b - muscleSets(state, m, now) - (extra?.[m] || 0)) / Math.max(1, b)));
}

function addPlannedSets(extra, profile, sets) {
  for (const m of profile.primary || []) extra[m] = (extra[m] || 0) + sets;
  for (const m of profile.secondary || []) extra[m] = (extra[m] || 0) + sets * POLICY.secondarySetCredit;
}

// 지난 같은 부위 세션(오늘 이전)에 한 운동 id.
export function lastSessionExercises(state, part, now = new Date()) {
  const today = localISODate(now);
  const xs = (state.performance || []).filter((p) => p.part === part && p.date < today);
  if (!xs.length) return new Set();
  const last = xs.reduce((a, p) => (p.date > a.date ? p : a));
  return new Set(xs.filter((p) => p.sessionId === last.sessionId).map((p) => p.exerciseId));
}

// 미리보기 안내: 지난 같은 부위 세션과 같은 메인 운동 이름. 메인은 돌리지 않는다(정책 12절)는 걸 보여 준다(10/12 메모).
export function keptMains(state, session, now = new Date()) {
  const last = lastSessionExercises(state, session.part, now);
  const core = CORE_SLOTS[session.part] || [];
  return session.exercises.filter((e) => core.includes(e.slot) && last.has(e.exerciseId)).map((e) => e.name);
}

// 이번 주(최근 6일) 같은 부위를 이미 했으면(PT, 그 부위 운동이 든 전신 날 포함) 오늘 강조를 미리 골라 둔다.
// 첫 번째 세션이면 강조 없음. 반환: { id, why } 또는 null.
// 고르는 기준은 이번 주(최근 7일)에 실제로 한 세트다(2026-11-30). 짝마다 대표 근육(가슴은 가슴, 어깨는 옆 어깨)이
// 주간 예산을 덜 채운 쪽을 강조한다. 세트는 emphasisRest 와 같은 확실한 세트로 세고, 그쪽을 강조한 PT 가 있으면 다 채운 것으로 본다.
// 전에는 지난번 칩 이름의 반대를 골랐다. 11/30 밀기는 칩이 가슴이었지만 가슴 2세트뿐이었고 어깨는 11/26 PT 에서 많이 해서,
// 12/2 에 어깨가 또 골라졌다. 두 쪽이 같으면(세트 기록이 없을 때) 지난번 강조의 반대, 지난번에 강조가 없었으면 주간 부족분이 큰 쪽.
export function autoEmphasis(state, part, now = new Date()) {
  const pair = EMPHASIS_ALTERNATE[part];
  if (!pair) return null;
  const today = localISODate(now);
  const prev = (state.history || []).filter((h) => h.date < today && inWindow(h.date, now, 6) && sessionParts(state, h).includes(part));
  if (!prev.length) return null;
  const label = (id) => EMPHASIS[part].find((x) => x.id === id).label;
  const keyOf = (id) => Object.values(EMPHASIS_REST[part] || {}).find((r) => r.other === id)?.check || EMPHASIS[part].find((x) => x.id === id).muscles;
  const filled = (id) => {
    const ms = keyOf(id);
    return ms.reduce((a, m) => { const x = sureMuscleSets(state, m, now); const r = x.sets / (MUSCLE_BUDGET[m] || 8); return a + (x.focus ? Math.max(1, r) : r); }, 0) / ms.length;
  };
  const [fa, fb] = pair.map(filled);
  if (Math.abs(fa - fb) > 1e-9) {
    const id = fa < fb ? pair[0] : pair[1];
    return { id, why: `이번 주 두 번째 세션이라 주간 세트가 더 부족한 ${josa(label(id), "을", "를")} 강조했습니다.` };
  }
  const last = prev.reduce((a, h) => (h.date >= a.date ? h : a));
  if (pair.includes(last.emphasis)) {
    const id = pair.find((x) => x !== last.emphasis);
    return { id, why: `이번 주 두 번째 세션이라 지난번(${label(last.emphasis)})과 번갈아 ${josa(label(id), "을", "를")} 강조했습니다.` };
  }
  const need = (id) => { const ms = EMPHASIS[part].find((x) => x.id === id).muscles; return ms.reduce((a, m) => a + muscleNeed(state, m, now), 0) / ms.length; };
  const id = pair.reduce((a, b) => (need(b) > need(a) ? b : a));
  return { id, why: `이번 주 두 번째 세션이라 주간 세트가 더 부족한 ${josa(label(id), "을", "를")} 강조했습니다.` };
}

// 이번 주(최근 7일) 그 근육이 확실히 받은 세트와, 그 세트를 준 마지막 기록. 강조한 날 반대쪽을 뺄지 정할 때만 쓴다.
// 직접 한 운동과 옮겨 적은 PT 운동은 그대로 센다. 운동을 옮겨 적지 않은 PT 는 강조 근육 몫만 센다.
// 강조한 PT 의 나머지 몫은 평소 비율로 나눈 추정인데, 11/26 어깨 PT 는 가슴을 하지 않았지만 추정으로는 가슴이 3세트 넘게 잡혔다.
// focus: 운동을 옮겨 적지 않았어도 그 근육을 강조한 PT 가 있었는지. 세트 추정은 평소 세트 수(typicalSets)를 따라 작거나
// 0이 되지만(직접 한 기록이 없을 때), 트레이너와 어깨 위주로 한 날이면 유지 세트는 넘었다고 본다(11/26 메모로는 옆 어깨만 11세트).
function sureMuscleSets(state, muscle, now) {
  let sets = 0, last = null, focus = false;
  for (const h of state.history || []) {
    if (!inWindow(h.date, now, 7)) continue;
    let n = 0, focused = false;
    if (h.source === 'pt') {
      const typed = Array.isArray(h.ptExercises) && h.ptExercises.length > 0;
      const emph = emphasisMuscles(h.part, h.emphasis);
      focused = !typed && emph.includes(muscle);
      if (typed || !emph.length || focused) n = ptMuscleSets(state, h)[muscle] || 0;
    } else {
      for (const p of state.performance || []) if (p.sessionId === h.id) n += creditMuscles({}, p, mainSetCount(p))[muscle] || 0;
    }
    if (n <= 0 && !focused) continue;
    sets += n;
    if (focused) focus = true;
    if (!last || h.date >= last.date) last = h;
  }
  return { sets, last, focus };
}

// 강조한 날 빼는 자리와 그 안내 (정책 15절, 2026-11-30). 반환: { skipSlots, note }.
// 늘 빼는 자리(가슴 날의 어깨 프레스)에, 반대쪽 근육이 이번 주 유지 세트를 이미 받았으면 유지로 남기던 자리까지 더한다.
export function emphasisRest(state, part, id, now = new Date()) {
  const rule = EMPHASIS_REST[part]?.[id];
  if (!rule) return { skipSlots: [], note: '' };
  const got = rule.check.map((m) => ({ m, ...sureMuscleSets(state, m, now) }));
  const done = got.length > 0 && got.every((x) => x.focus || x.sets >= (MUSCLE_BUDGET[x.m] || 8) * POLICY.maintenanceShare);
  if (!done) return { skipSlots: [...rule.skip], note: '' };
  const last = got.map((x) => x.last).reduce((a, h) => (h.date >= a.date ? h : a));
  const other = EMPHASIS[part].find((x) => x.id === rule.other)?.label || '';
  // 날짜와 기록 이름 사이는 줄이 바뀌지 않는 공백(다른 안내와 이어 붙어 길어져도 '11/26 / PT에서'로 꺾이지 않게)
  const when = `${+last.date.slice(5, 7)}/${+last.date.slice(8, 10)}\u00a0${last.source === 'pt' ? 'PT' : PART_LABEL[last.part] || ''}`;
  return { skipSlots: [...rule.skip, ...rule.keep], note: `${josa(other, '은', '는')} ${when}에서 했으니 오늘 계획에서 뺐습니다.` };
}

function partNeed(state, part, now) {
  const ms = PART_MUSCLES[part] || [];
  return ms.length ? ms.reduce((a, m) => a + muscleNeed(state, m, now), 0) / ms.length : 0;
}

// 기록 하나가 다룬 부위. 전신 세션(part 'full')은 운동 기록마다 원래 부위가 남아 있어서 그 부위들을 돌려준다(정책 25절).
export function sessionParts(state, h) {
  if (h.part !== 'full') return [h.part];
  return [...new Set((state.performance || []).filter((p) => p.sessionId === h.id && p.part !== 'full').map((p) => p.part))];
}

// 기록 하나가 그 부위에 준 세트. 전신 세션은 그 부위 운동의 본세트를 센다(스트레칭 제외).
export function partSetsOf(state, h, part) {
  if (h.part === part) return h.volumeUnknown ? typicalSets(state, part) : Number.isFinite(+h.workSets) ? +h.workSets : 0;
  if (h.part !== 'full') return 0;
  return (state.performance || []).filter((p) => p.sessionId === h.id && p.part === part && p.slot !== 'stretch').reduce((a, p) => a + mainSetCount(p), 0);
}

export function daysSince(state, part, now = new Date()) {
  const xs = state.history.filter((h) => sessionParts(state, h).includes(part)).map((h) => parseDateLocal(h.date)).filter((d) => d && d.getTime() <= endOfDay(now));
  if (!xs.length) return 99;
  const last = Math.max(...xs.map((d) => d.getTime()));
  return Math.max(0, Math.floor((now.getTime() - last) / DAY));
}

// 세트 수를 모르는 기록(PT)은 그 부위를 직접 한 최근 세션 5번의 세트 수 중앙값으로 친다(정책 18절).
// 직접 한 기록이 없으면 0. 가볍게 한 날은 평소 양이 아니라서 뺀다.
export function typicalSets(state, part) {
  const xs = directSessions(state, part).map((h) => +h.workSets).sort((a, b) => a - b);
  return xs.length ? xs[Math.floor((xs.length - 1) / 2)] : 0;
}

export function weeklySets(state, part, now = new Date()) {
  return state.history.filter((h) => inWindow(h.date, now, 7)).reduce((a, h) => a + partSetsOf(state, h, part), 0);
}

function sessionsWithin(state, part, hours, now) {
  return state.history.filter((h) => { const d = parseDateLocal(h.date); return sessionParts(state, h).includes(part) && d && d.getTime() >= now.getTime() - hours * 3600000 && d.getTime() <= endOfDay(now); }).length;
}

function recentPT(state, part, now) {
  return state.history.some((h) => h.source === 'pt' && h.part === part && inWindow(h.date, now, 3));
}

// 오늘 컨디션. 컨디션 값은 그날 확인한 것만 믿는다: 어제 고른 근육통·피로가 오늘 추천을 움직이지 않게,
// 오늘 확인하지 않은 항목은 기본값(보통, 근육통 없음, 통증 없음)으로 본다.
// 시간·강도는 계획에 쓸 값으로 남기되, confirmed 에 없으면 시작할 때 다시 고르게 한다.
export const CHECK_DEFAULTS = { energy: 'normal', upperDoms: 0, lowerDoms: 0, pain: 'none' };
export const CHECK_KEYS = ['energy', 'upperDoms', 'lowerDoms', 'pain', 'minutes', 'intensity'];

export function checkConfirmed(state, now = new Date()) {
  const c = state.check || {};
  return c.day === localISODate(now) && Array.isArray(c.confirmed) ? c.confirmed : [];
}

export function effectiveCheck(state, now = new Date()) {
  const c = state.check || {};
  const ok = checkConfirmed(state, now);
  const out = { ...c };
  for (const [k, v] of Object.entries(CHECK_DEFAULTS)) if (!ok.includes(k)) out[k] = v;
  return out;
}

// 오늘 날짜로 저장된 기록 (직접 한 세션 + PT).
export function todaysHistory(state, now = new Date()) {
  const today = localISODate(now);
  return state.history.filter((h) => h.date === today);
}

// extra: 오늘 이미 운동을 마친 뒤 추가로 할 때. 오늘 한 부위는 빼고, PT 요일 규칙은 건너뛴다.
export function recommendPart(state, now = new Date(), { extra = false } = {}) {
  const c = effectiveCheck(state, now);
  const detail = [];
  const today = localISODate(now);
  const doneToday = todaysHistory(state, now);
  const ptToday = doneToday.some((h) => h.source === 'pt');
  // 추가 운동은 오늘 한 부위를 어느 경로에서도 다시 권하지 않는다 (2026-10-04: 일요일 Core 를 마쳐도 "추가로 Core"가 떴다).
  const doneParts = new Set(doneToday.flatMap((h) => sessionParts(state, h)));
  const noRepeat = (r) => (extra && doneParts.has(r.part)
    ? { part: 'rest', confidence: '높음', why: `오늘 ${r.part.toUpperCase()}는 이미 했습니다. ${r.home ? '집에서 더 할 운동은 없습니다.' : '추가로 할 부위가 없습니다.'}`, detail: [...(r.detail || []), `${r.part.toUpperCase()}: 오늘 이미 함`] }
    : r);
  if (doneToday.length && !extra) return { part: 'done', confidence: '높음', why: '오늘 운동을 이미 마쳤습니다. 추가 운동은 선택입니다.', detail: ['오늘 기록 있음'] };
  if (c.energy === 'very_tired') return { part: 'rest', confidence: '높음', why: '전신 피로가 매우 높아 회복을 우선합니다.', detail: ['매우 피곤해서 휴식'] };
  const dow = now.getDay();
  // 헬스장을 못 가는 날은 PT 도 없으므로 휴무 규칙이 PT 요일보다 먼저다.
  if (c.gymClosedDate === today) return noRepeat({ part: 'core', home: true, confidence: '높음', why: '오늘은 헬스장에 못 가서 집에서 할 수 있는 Core를 추천합니다.', detail: ['헬스장 휴무라서 홈 운동'] });
  // PT 요일은 "보통 그날"일 뿐 확정이 아니다(선생님 사정으로 바뀜). 오늘 PT 가 없다고 하면 일반 추천으로.
  if (!extra && state.settings.ptDay === dow && !ptToday && c.noPtDate !== today) return { part: 'pt', confidence: '보통', why: '보통 PT가 있는 요일입니다. PT를 마친 뒤 기록하면 다음 추천에 반영합니다. 오늘 PT가 없으면 아래 "오늘 PT 없어요"를 누르세요.', detail: ['PT 예정 요일'] };
  if (ptToday && !extra) return { part: 'rest', confidence: '높음', why: '오늘 PT 기록이 있어 추가 웨이트보다 회복을 우선합니다.', detail: ['오늘 PT 기록 있음'] };
  if (dow === 0 && state.settings.gymClosedSunday) return noRepeat({ part: 'core', home: true, confidence: '높음', why: '일요일 헬스장 휴무라 집에서 할 수 있는 Core를 추천합니다.', detail: ['일요일 휴무라서 홈 Core'] });
  const score = {};
  for (const p of ['push', 'pull', 'lower']) {
    const d = daysSince(state, p, now), sets = weeklySets(state, p, now), need = partNeed(state, p, now);
    let v = Math.min(d, 7) * 1.15 + (POLICY.initialWeeklyBudget[p] - sets) * 0.18 + need * 2.2;
    if (sessionsWithin(state, p, POLICY.minGapHours, now)) v -= 6;
    if (recentPT(state, p, now)) v -= 3.5;
    score[p] = v;
    detail.push(`${p.toUpperCase()}: ${d >= 99 ? '최근 기록 없음' : d + '일 전'}, 7일 ${sets}세트, 볼륨 필요도 ${need.toFixed(2)}`);
  }
  if (c.upperDoms >= 2) { score.push -= 2.5; score.pull -= 2; }
  if (c.lowerDoms >= 2) score.lower -= 4;
  if (c.upperDoms >= 3) { score.push = -999; score.pull = -999; }
  if (c.lowerDoms >= 3) score.lower = -999;
  if (c.pain === 'shoulder') { score.push = -999; score.pull -= 2; detail.push('어깨 통증: Push 제외'); }
  if (c.pain === 'back') { score.lower -= 4; score.pull -= 2; detail.push('허리 통증: Lower/Pull 우선순위 감소'); }
  if (c.pain === 'knee') { score.lower = -999; detail.push('무릎 통증: Lower 제외'); }
  if (c.energy === 'tired') { score.lower -= 1.5; detail.push('피곤: 하체 우선순위 감소'); }
  if (extra) {
    for (const p of doneParts) if (p in score) { score[p] = -999; detail.push(`${p.toUpperCase()}: 오늘 이미 함`); }
    // 다른 큰 부위가 모두 막혀 있으면 짧은 Core 를 권한다.
    if (Object.values(score).every((v) => v <= -900)) return noRepeat({ part: 'core', confidence: '보통', why: '오늘 다른 부위를 이미 했거나 쉬어야 해서, 추가로 한다면 짧은 Core 를 권합니다.', detail });
  }
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] <= -900) return { part: 'rest', confidence: '높음', why: '지금 근육통/통증 조건에서는 웨이트 세션을 추천하지 않습니다.', detail };
  const part = ranked[0][0], gap = ranked[0][1] - ranked[1][1], n = state.history.filter((h) => sessionParts(state, h).includes(part)).length;
  return { part, score, detail, confidence: n >= 3 && gap > 1.5 ? '높음' : n >= 1 ? '보통' : '낮음', why: `회복 조건을 먼저 보고, 최근 간격·PT·주간 세트·근육별 부족분을 합쳐 ${part.toUpperCase()}를 골랐습니다.` };
}

export function supportsSlot(profile, slot) {
  return (SLOT_COMPAT[slot] || [slot]).includes(profile.role);
}

// 집에서 할 때(home)는 장비 불필요 운동과 설정의 '집에 있는 장비'만 쓴다.
export function isAvailable(state, profile, { home = state.session?.home ?? false } = {}) {
  if (!profile) return false;
  if (home && profile.equipment !== 'none' && !(state.settings.homeEquipment || []).includes(profile.equipment)) return false;
  if (profile.risk === 'hinge' && state.settings.avoidHinge !== false) return false;
  if (profile.kneeling && effectiveCheck(state).pain === 'knee') return false;
  // 허리 통증을 고른 날은 바를 등에 얹는 운동(axial)을 계획, 교체, 운동 추가 어디에도 내지 않는다(정책 23절).
  if (profile.axial && effectiveCheck(state).pain === 'back') return false;
  if (profile.equipment !== 'none' && !hasEquipment(state.settings.equipment, profile.equipment)) return false;
  if ((state.settings.unavailableExercises || []).includes(profile.id)) return false;
  if ((state.session?.tempUnavailable || []).includes(profile.id)) return false;
  return true;
}

export function partPool(state, part) {
  const ids = [...(DB[part] || []).map((x) => x.id), ...(state.customExercises || []).filter((x) => x.part === part).map((x) => x.id)];
  return ids.map((id) => profileFor(state, id)).filter(Boolean);
}

function optionNeedScore(state, profile, now, extra = null) {
  const prim = profile.primary || [];
  const deficit = prim.length ? prim.reduce((a, m) => a + muscleNeed(state, m, now, extra), 0) / prim.length : 0;
  return deficit * 10 + (profile.priority || 0) / 20;
}

// 교체나 운동 추가로만 고르는 운동(manualOnly)은 계획에 넣지 않는다. 교체 후보(replacementCandidates)에는 남는다.
// opts.backDay: 허리 통증을 고른 하체 날의 스쿼트 자리. 허리 날 운동(고블릿 박스 스쿼트)을 넣을 수 있고 가장 먼저 고른다(정책 23절).
export function chooseForSlot(state, part, slot, used, now = new Date(), opts = {}) {
  return partPool(state, part)
    .filter((e) => supportsSlot(e, slot) && (!e.manualOnly || (opts.backDay && e.backDay)) && isAvailable(state, e, opts) && !used.has(e.id))
    .sort((a, b) => (roleScore(b, slot, opts) - roleScore(a, slot, opts)) || (slotScore(state, b, now, opts) - slotScore(state, a, now, opts)) || (b.priority - a.priority))[0] || null;
}

// avoid: "다시 추천"에서 직전 구성. 같은 역할의 다른 운동이 있으면 그쪽으로 바뀌고, 없으면 그대로 남는다.
function roleScore(p, slot, opts) {
  return (p.role === slot ? 20 : 0) - (opts.avoid?.has(p.id) ? 15 : 0) + (opts.backDay && p.backDay ? 30 : 0);
}

function slotScore(state, p, now, opts) {
  return optionNeedScore(state, p, now, opts.extra) - (opts.recent?.has(p.id) ? POLICY.accessoryRepeatPenalty : 0) - (opts.avoid?.has(p.id) ? 3 : 0);
}

// 좌우 운동의 양쪽 사이 휴식(초). 안내 문구는 "숨이 고를 때까지, 30초에서 1분"이다(11/9 불가리안 메모).
// 11/9 불가리안 2세트가 준비부터 약 12분 걸렸다. 이 값으로 예상은 11분이다(전에는 8분).
export const SIDE_REST = 45;

export function estimateMinutes(profile, sets, withFullWarmup = false) {
  // 스트레칭: 버티는 시간(범위 중간)에 좌우 자세 바꾸기를 더한다. 준비 동작이 짧아 setup 을 따로 두지 않는다.
  if (isStretch(profile)) {
    const hold = (profile.range[0] + profile.range[1]) / 2, sides = profile.unilateral ? 2 : 1;
    return 0.5 + (sets * sides * (hold + HOLD.switch)) / 60 + (Math.max(0, sets - 1) * profile.rest) / 60;
  }
  const setup = profile.compound ? 2.5 : 1.2;
  const warm = withFullWarmup && profile.compound ? 5 : profile.compound ? 1.5 : 0.5;
  // 좌우를 따로 하는 반복 운동은 한 세트에 양쪽을 다 한다(정책 23절).
  // 하체 복합 운동(불가리안, 스플릿 스쿼트)은 숨이 차서 양쪽 사이에 쉰다. 한 팔 로우처럼 숨이 차지 않는 운동은 바로 바꾼다.
  const sides = profile.unilateral && profile.measure !== 'seconds' && !profile.alternating ? 2 : 1;
  const per = 0.75 * sides + (sides === 2 && profile.compound && profile.part === 'lower' ? SIDE_REST / 60 : 0);
  return setup + warm + per * sets + Math.max(0, sets - 1) * (profile.rest / 60);
}

export function adjustedSetCount(state, profile, part, minutes, slot, now = new Date()) {
  const core = (CORE_SLOTS[part] || []).includes(slot);
  let n = profile.sets || 2;
  if (minutes <= 30 && n > 2) n--;
  if (state.check.energy === 'tired' && n > 2) n--;
  if (state.check.intensity === 'light' && n > 2) n--;
  const prim = profile.primary || [];
  const over = prim.length && prim.every((m) => MUSCLE_BUDGET[m] && muscleSets(state, m, now) >= MUSCLE_BUDGET[m] + 2);
  if (over && !core && n > 2) n--;
  if (POLICY.initialWeeklyBudget[part] && weeklySets(state, part, now) >= POLICY.initialWeeklyBudget[part] + 5 && !core && n > 2) n--;
  return Math.max(2, Math.min(4, n));
}

// 전신 날 (정책 25절, 2026-11-30 사용자 결정). 11/30 하체를 먼저 다 하고 가슴을 하려다 하체에서 힘이 다 빠져 상체를 거의 못 했다.
// 하체, 밀기, 당기기마다 첫 핵심 자리에서 한 종목씩 2세트. 이번 주에 가장 덜 한 부위(근육 부족분 평균)가 먼저 온다.
// 남는 시간에는 보조 운동을 2세트씩 더한다. 부위를 같은 순서로 돌아가며 하나씩 고르고, 그 부위 안에서는 이번 주 세트가
// 가장 모자란 근육의 운동을 고른다. 부족분만 보면 한 부위로 몰린다(11/30 실기록: 하체 보조만 세 개). 하체 복합 운동은 한 종목만이라
// 하체 보조는 무릎이나 엉덩이만 쓰는 자리(레그컬, 레그 익스텐션, 어브덕션)에서만 고른다.
// 종목 상한을 채우고도 시간이 남으면 세트를 3개까지 늘린다(known-issues 21). 상체 핵심, 보조, 하체 핵심 순서라 하체는 가장 나중에 늘어난다.
export const FULL_EXTRA_SLOTS = {
  lower: ['hamstring', 'secondary_lower', 'glute_med'],
  push: ['vertical_push', 'lateral_delt', 'triceps', 'chest_isolation'],
  pull: ['horizontal_pull', 'rear_delt', 'biceps'],
};
export const FULL_SETS = { base: 2, max: 3 };

// 허리가 불편하다고 고른 날은 하체 핵심을 허리에 무게가 실리지 않는 레그 익스텐션 자리에서 고른다(스쿼트 계열 허리 통증 메모 10/29, 11/9, 11/23, 11/30).
function buildFullPlan(state, minutes, now, where) {
  const used = new Set(), planned = [];
  const order = [...FULL_PARTS].sort((a, b) => partNeed(state, b, now) - partNeed(state, a, now));
  const back = effectiveCheck(state, now).pain === 'back';
  for (const part of order) {
    const slot = part === 'lower' && back ? 'secondary_lower' : CORE_SLOTS[part][0];
    const e = chooseForSlot(state, part, slot, used, now, where);
    if (!e) continue;
    planned.push({ p: e, slot, part, main: true, sets: FULL_SETS.base });
    used.add(e.id);
  }
  const firstCompoundIdx = () => planned.findIndex((x) => x.p.compound);
  const total = () => { const f = firstCompoundIdx(); return planned.reduce((a, x, i) => a + estimateMinutes(x.p, x.sets, i === f), 0); };
  const budget = minutes * 1.06;
  let est = total();
  const maxCount = minutes <= 30 ? 4 : minutes <= 45 ? 5 : minutes <= 60 ? 6 : minutes <= 75 ? 7 : 8;
  const extra = {};
  for (const x of planned) addPlannedSets(extra, x.p, x.sets);
  const recent = new Set(FULL_PARTS.flatMap((part) => [...lastSessionExercises(state, part, now)]));
  const sel = { ...where, extra, recent };
  let open = order.flatMap((part) => FULL_EXTRA_SLOTS[part].map((slot) => ({ part, slot })));
  // 한 바퀴를 도는 동안 아무것도 더하지 못하면 멈춘다. 고른 자리는 넣든 못 넣든 닫으므로 반복은 끝난다.
  for (let turn = 0, misses = 0; open.length && planned.length < maxCount && misses < order.length; turn++) {
    const part = order[turn % order.length];
    const provisional = new Set(used);
    let best = null;
    for (const o of open.filter((x) => x.part === part)) {
      const e = chooseForSlot(state, part, o.slot, provisional, now, sel);
      if (!e || (part === 'lower' && e.compound)) continue;
      const score = slotScore(state, e, now, sel) + (e.role === o.slot ? 5 : 0);
      if (!best || score > best.score) best = { p: e, slot: o.slot, score };
      provisional.add(e.id);
    }
    if (!best) { misses++; continue; }
    open = open.filter((x) => !(x.part === part && x.slot === best.slot));
    const cost = estimateMinutes(best.p, FULL_SETS.base, false);
    if (est + cost > budget) { misses++; continue; }
    planned.push({ p: best.p, slot: best.slot, part, main: false, sets: FULL_SETS.base });
    used.add(best.p.id);
    addPlannedSets(extra, best.p, FULL_SETS.base);
    est += cost;
    misses = 0;
  }
  const growOrder = [...planned.filter((x) => x.main && x.part !== 'lower'), ...planned.filter((x) => !x.main), ...planned.filter((x) => x.main && x.part === 'lower')];
  for (const x of growOrder) {
    if (est >= minutes * 0.9) break;
    if (x.sets >= FULL_SETS.max) continue;
    x.sets++;
    const next = total();
    if (next > budget) { x.sets--; continue; }
    est = next;
  }
  const f = firstCompoundIdx();
  return {
    planned: planned.map((x, i) => ({ id: x.p.id, slot: x.slot, sets: x.sets, warmupLevel: i === f ? 'full' : x.p.compound ? 'short' : 'none' })),
    estimatedMinutes: Math.round(total()),
    emphasisHits: [],
  };
}

// 허리 통증을 고른 하체 날 (정책 23절, 2026-12-04 사용자 결정). 허리 통증 다섯 번(10/29~12/3)은 모두 운동하는 도중에
// 깊이 앉는 스쿼트 계열에서 났다. 바를 등에 얹는 운동은 isAvailable 에서 빠지고, 하체 복합 운동은 벤치까지만 앉는
// 고블릿 박스 스쿼트 하나다(JuggernautAI 의 스쿼트 재활처럼 박스로 깊이를 정한다). 편측 자리(불가리안)와 스쿼트 보조 자리는 비운다.
// 남는 시간에는 허리 메모가 한 번도 없던 기구 운동부터 한 세트씩 돌아가며 늘린다. 기구는 4세트, 복합은 3세트까지이고
// 가볍게 하거나 피곤한 날은 하나 덜 늘린다. 그래도 고른 시간보다 짧으면 미리보기에서 이유를 알린다(note).
export const BACK_DAY = { skip: ['unilateral', 'secondary_squat'], maxSets: 4, maxCompound: 3 };

// 반환: { planned: [{ id, slot, sets, warmupLevel }], estimatedMinutes, emphasisHits, skipSlots, note }
// emphasisHits: 강조 근육 운동 이름들. 0개나 1개면 종목을 늘리지 못했다고 미리보기에서 안내한다.
// skipSlots: 허리 날에 일부러 비운 자리. 세션에 남겨 '빠진 핵심 동작'으로 보지 않게 한다. note: 미리보기에 보일 계획 설명.
// where.emphasis: 오늘 강조할 근육 목록. 강조 운동은 앞으로 오고 세트 +1, 나머지 핵심은 2세트(유지),
// 보조 자리는 강조 근육 운동이 먼저(같은 역할의 두 번째 운동도 허용).
// where.skipSlots: 강조한 날 비우는 자리(emphasisRest). 가슴 날의 어깨 프레스, 그 주에 이미 한 반대쪽 자리.
export function buildPlan(state, part, minutes, now = new Date(), where = {}) {
  if (part === 'full') return buildFullPlan(state, minutes, now, where);
  const used = new Set(), planned = [];
  const emph = new Set(where.emphasis || []);
  // focus: 주로 쓰는 근육(스쿼트류는 대퇴사두). 없으면 primary. 엉덩이 강조가 스쿼트 강조가 되지 않게 한다.
  const hits = (p) => emph.size > 0 && (p.focus || p.primary || []).some((m) => emph.has(m));
  const maxCount = part === 'core' ? (minutes <= 20 ? 4 : 8) : minutes <= 30 ? 4 : minutes <= 45 ? 5 : minutes <= 60 ? 6 : 7;
  const back = part === 'lower' && effectiveCheck(state, now).pain === 'back';
  // where.skipSlots: 강조한 날 빼는 자리(emphasisRest). 늘 채우는 핵심 자리라도 여기 있으면 비워 둔다.
  const skipped = new Set([...(where.skipSlots || []), ...(back ? BACK_DAY.skip : [])]);
  const slotsOf = (list) => (list || []).filter((x) => !skipped.has(x));
  // 하체 복합 운동 제한 (정책 23절): 평소에는 바를 등에 얹는 운동(axial)을 하루 한 종목, 허리 날에는 복합 운동을 한 종목만 넣는다.
  // 허리 통증 세 번(10/29, 11/23, 12/3)이 앞의 스쿼트를 한계까지 한 뒤 두 번째로 바를 얹은 운동에서 났다.
  // 하나를 넣으면 같은 종류의 나머지를 이미 쓴 것으로 돌려 다른 자리에서 다시 고르지 않는다. 교체와 운동 추가로는 고를 수 있다.
  const limited = (p) => part === 'lower' && (back ? p.compound : p.axial);
  const take = (p) => {
    used.add(p.id);
    if (limited(p)) for (const x of partPool(state, part)) if (limited(x)) used.add(x.id);
  };
  for (const slot of slotsOf(CORE_SLOTS[part])) {
    const e = chooseForSlot(state, part, slot, used, now, back && slot === 'squat' ? { ...where, backDay: true } : where);
    if (!e) continue;
    let sets = adjustedSetCount(state, e, part, minutes, slot, now);
    if (emph.size) sets = hits(e) ? Math.min(4, sets + 1) : Math.min(2, sets);
    if (back && e.compound) sets = Math.min(sets, BACK_DAY.maxCompound);
    planned.push({ p: e, slot, sets });
    take(e);
  }
  const order = SESSION_ORDER[part] || [];
  const sortPlan = () => planned.sort((a, b) => (hits(b.p) - hits(a.p)) || (order.indexOf(a.slot) - order.indexOf(b.slot)));
  const firstCompoundIdx = () => planned.findIndex((x) => x.p.compound);
  const total = () => { const f = firstCompoundIdx(); return planned.reduce((a, x, i) => a + estimateMinutes(x.p, x.sets, i === f), 0); };
  sortPlan();
  let est = total();
  for (let i = planned.length - 1; i >= 0 && est > minutes * 1.05; i--) {
    if (planned[i].sets > 2) { planned[i].sets--; est = total(); }
  }
  // 보조 종목: 오늘 계획된 세트까지 포함한 부족분으로 하나씩 고른다(고를 때마다 다시 계산).
  const extra = {};
  for (const x of planned) addPlannedSets(extra, x.p, x.sets);
  const sel = { ...where, extra, recent: lastSessionExercises(state, part, now) };
  const coreSlots = slotsOf(CORE_SLOTS[part]);
  const emphSlots = emph.size ? [...coreSlots, ...slotsOf(EMPHASIS_SLOTS[part])] : [];
  let open = [...slotsOf(OPTIONAL_SLOTS[part]), ...emphSlots];
  while (open.length && planned.length < maxCount) {
    const provisional = new Set(used);
    const cands = [];
    for (const slot of open) {
      const e = chooseForSlot(state, part, slot, provisional, now, sel);
      if (!e || (emphSlots.includes(slot) && !hits(e))) continue;
      cands.push({ p: e, slot, score: slotScore(state, e, now, sel) + (e.role === slot ? 5 : 0) + (hits(e) ? 20 : 0) });
      provisional.add(e.id);
    }
    if (!cands.length) break;
    cands.sort((a, b) => b.score - a.score);
    const o = cands[0];
    open = open.filter((x) => x !== o.slot);
    const sets = Math.min(hits(o.p) ? 3 : 2, adjustedSetCount(state, o.p, part, minutes, o.slot, now));
    const cost = estimateMinutes(o.p, sets, false);
    if (est + cost <= minutes * 1.06 || (minutes >= 60 && planned.length < 5)) {
      planned.push({ p: o.p, slot: o.slot, sets });
      take(o.p);
      addPlannedSets(extra, o.p, sets);
      est += cost;
    }
  }
  // 같은 패턴의 두 번째 운동: 역할이 그 자리인 운동만, 2세트 (정책 8절)
  for (const slot of slotsOf(SECOND_SLOTS[part])) {
    if (planned.length >= maxCount) break;
    const e = chooseForSlot(state, part, slot, used, now, sel);
    if (!e || e.role !== slot) continue;
    const sets = Math.min(2, adjustedSetCount(state, e, part, minutes, slot, now));
    const cost = estimateMinutes(e, sets, false);
    if (est + cost > minutes * 1.06) continue;
    planned.push({ p: e, slot, sets });
    take(e);
    est += cost;
  }
  // 허리 날: 기구 운동부터 한 세트씩 돌아가며 늘린다(BACK_DAY). 가볍게 하거나 피곤한 날은 상한이 하나 낮다.
  const easier = back && (['tired', 'very_tired'].includes(state.check.energy) || state.check.intensity === 'light');
  if (back) {
    const cap = (p) => (p.compound ? BACK_DAY.maxCompound : BACK_DAY.maxSets) - (easier ? 1 : 0);
    const grow = [...planned.filter((x) => !x.p.compound), ...planned.filter((x) => x.p.compound)];
    est = total();
    for (let grew = true; grew && est < minutes * 0.9;) {
      grew = false;
      for (const x of grow) {
        if (est >= minutes * 0.9) break;
        if (x.sets >= cap(x.p)) continue;
        x.sets++;
        const next = total();
        if (next > minutes * 1.06) { x.sets--; continue; }
        est = next;
        grew = true;
      }
    }
  }
  // 남는 시간에 맨몸 스트레칭 (정책 22절). 순위대로 넣고, 다 안 들어가면 세트를 줄여 본다.
  // 운동 종목 상한(maxCount)과 따로 센다: 코어는 8종목을 채우면 시간을 늘려도 더 넣을 것이 없었다.
  // 교체나 운동 추가로만 고르는 스트레칭(manualOnly)은 넣지 않는다.
  if (STRETCH_PARTS.includes(part)) {
    const pool = partPool(state, part).filter((x) => isStretch(x) && !x.manualOnly && isAvailable(state, x, where) && !used.has(x.id)).sort((a, b) => b.priority - a.priority);
    for (const x of pool) {
      for (let sets = x.sets; sets >= 1; sets--) {
        const cost = estimateMinutes(x, sets);
        if (est + cost > minutes * 1.06) continue;
        planned.push({ p: x, slot: 'stretch', sets });
        used.add(x.id);
        est += cost;
        break;
      }
    }
  }
  sortPlan();
  const f = firstCompoundIdx();
  const estimatedMinutes = Math.round(total());
  return {
    planned: planned.map((x, i) => ({ id: x.p.id, slot: x.slot, sets: x.sets, warmupLevel: i === f ? 'full' : x.p.compound ? 'short' : 'none' })),
    estimatedMinutes,
    emphasisHits: planned.filter((x) => hits(x.p)).map((x) => x.p.name),
    skipSlots: back ? [...BACK_DAY.skip] : [],
    note: back ? backDayNote({ box: planned.find((x) => x.p.backDay)?.p, minutes, est: estimatedMinutes, most: BACK_DAY.maxSets - (easier ? 1 : 0), strength: state.check.intensity === 'strength' }) : '',
  };
}

// 허리 날 미리보기 설명. 멈추는 기준은 통증을 재며 운동을 이어 가는 방법(Silbernagel 2007)에서 왔다:
// 아프다고 바로 그만두지 않고, 운동 전보다 더 아파질 때 그 운동을 끝낸다.
// most: 그날 기구 운동 세트의 상한. 가볍게 하는 날에 "4개까지"라고 하면 계획과 다르다.
// strength: 근력 중심을 골랐어도 허리 날 운동은 무거운 날이 되지 않는다(heavyEligible). 말하지 않으면 빠진 것처럼 보인다.
// 운동 이름, '그 운동은', '근력 중심'은 가운데서 줄이 꺾이지 않게 붙인다(known-issues 56, 12/4 실측: 320 폭 '고블릿 / 박스 스쿼트를').
function backDayNote({ box, minutes, est, most, strength }) {
  const tight = (s) => s.split(' ').join(String.fromCharCode(0xa0));
  const name = box ? tight(box.name) : '';
  return [
    `허리 통증을 고른 날이라 바를 등에 얹는 스쿼트와 불가리안을 빼고, ${box ? `벤치까지만 앉는 ${name} 하나와 ` : ''}무릎이나 엉덩이만 쓰는 운동으로 짰습니다.`,
    box ? `${josa(name, '을', '를')} 하다가 허리가 운동 전보다 더 아프면 ${tight('그 운동은')} 거기서 끝내고 다음 운동으로 넘어갑니다.` : '',
    est < minutes * 0.9 ? `세트를 ${most}개까지 늘려도 고른 ${minutes}분보다 짧게 끝납니다.` : '',
    strength ? `${tight('근력 중심을')} 골랐어도 허리가 불편한 날에는 무거운 세트를 넣지 않습니다.` : '',
  ].filter(Boolean).join(' ');
}

// 교체 후보: 같은 슬롯 먼저, 그다음 같은 부위의 다른 역할. 현재 세션 중복 제외.
// 전신 세션은 바꾸려는 운동의 원래 부위에서 고른다.
export function replacementCandidates(state, entry, now = new Date()) {
  const s = state.session;
  const used = new Set(s.exercises.filter((e) => e.uid !== entry.uid).map((e) => e.exerciseId));
  const part = s.part === 'full' ? entry.part || profileFor(state, entry.exerciseId)?.part || 'push' : s.part;
  return partPool(state, part)
    .filter((x) => x.id !== entry.exerciseId && isAvailable(state, x) && !used.has(x.id) && isStretch(x) === isStretch(entry))
    .map((x) => ({ ...x, sameSlot: supportsSlot(x, entry.slot) }))
    .sort((a, b) => (b.sameSlot - a.sameSlot) || ((b.role === entry.slot) - (a.role === entry.slot)) || (optionNeedScore(state, b, now) - optionNeedScore(state, a, now)) || (b.priority - a.priority));
}

export function missingCoreSlots(state) {
  const s = state.session;
  if (!s) return [];
  const slots = s.exercises.map((e) => e.slot);
  // 강조 때문에 일부러 비운 자리(session.skipSlots, 정책 15절)는 빠진 것으로 보지 않는다.
  return (CORE_SLOTS[s.part] || []).filter((slot) => !slots.includes(slot) && !(s.skipSlots || []).includes(slot));
}

// 추천 이유를 트레이너 말투 문장으로. 숫자 세부는 recommendPart().detail 에 남긴다.
export function explainRecommendation(state, rec, now = new Date()) {
  const out = [];
  const label = { push: '가슴·어깨·삼두', pull: '등·이두', lower: '하체', core: '코어' };
  const names = (ms) => ms.map((m) => MUSCLE_NAMES[m] || m).join('·');
  if (rec.part === 'rest' || rec.part === 'pt' || rec.part === 'done') return [rec.why];
  if (rec.part === 'core') return [rec.why, '굽히는 운동으로 복근을 직접 자극하고, 버티기 운동으로 마무리합니다.'];
  const d = daysSince(state, rec.part, now);
  out.push(d >= 99 ? `${label[rec.part]} 운동 기록이 아직 없어요.` : d === 0 ? `${josa(label[rec.part], '은', '는')} 오늘 이미 했지만 다른 부위가 더 지쳐 있어요.` : `${josa(label[rec.part], '을', '를')} ${d}일째 쉬었어요.`);
  const lack = (PART_MUSCLES[rec.part] || []).filter((m) => muscleSets(state, m, now) < (MUSCLE_BUDGET[m] || 8) * 0.5);
  if (lack.length) out.push(`이번 주 ${names(lack)} 세트가 목표의 절반도 안 됩니다.`);
  const enough = Object.keys(MUSCLE_BUDGET).filter((m) => muscleSets(state, m, now) >= MUSCLE_BUDGET[m]);
  if (enough.length) out.push(`${josa(names(enough), '은', '는')} 이번 주 목표 세트를 채웠어요.`);
  const c = effectiveCheck(state, now);
  if (c.upperDoms >= 2 || c.lowerDoms >= 2) out.push('근육통이 있는 부위는 뒤로 미뤘어요.');
  if (c.pain && c.pain !== 'none') out.push('통증이 있는 부위에 부담되는 세션은 피했어요.');
  if (state.history.some((h) => h.source === 'pt' && inWindow(h.date, now, 3))) out.push('최근 PT에서 한 부위는 우선순위를 낮췄어요.');
  return out;
}

// 받침 유무로 조사 고르기 (예: 이두는, 가슴은, 하체를)
export function josa(word, withBatchim, without) {
  const c = String(word).charCodeAt(String(word).length - 1);
  if (c < 0xac00 || c > 0xd7a3) return word + without;
  return word + ((c - 0xac00) % 28 ? withBatchim : without);
}

const MUSCLE_NAMES = { chest: '가슴', back: '광배', upper_back: '상부등', front_delt: '전면어깨', side_delt: '측면어깨', rear_delt: '후면어깨', triceps: '삼두', biceps: '이두', quads: '대퇴사두', hamstring: '햄스트링', glute: '둔근', calf: '종아리' };
