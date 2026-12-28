// 코칭 규칙: 운동 프로필 계산, 다음 처방(더블 프로그레션), 워밍업. 수치 근거는 docs/COACHING_POLICY.md.
import { catalogById, LADDERS } from './catalog.js';
import { setReps, EFFORT_RIR } from './schema.js';
import { roundTo, clamp, snapW, stepW } from './util.js';
import { ORDER, fatigueClass } from './order.js';
import { gripOf, gripById } from './grips.js';

// 목표(설정)에 따른 기본 반복 범위와 휴식 (정책 14절). 사용자가 운동별로 정한 범위가 있으면 그것이 우선.
// 근력: 복합 운동만 낮은 반복과 긴 휴식. 근육량: 카탈로그 그대로. 근지구력: 12~15회와 짧은 휴식.
// 근지구력 상한은 ACSM 2009 의 초중급자 권고(10~15회)를 따른다. 10~25회는 상급자 권고다(11/23 스쿼트 메모: 10회부터 숨이 찼다).
// 카탈로그 범위가 이미 15회보다 높은 운동(어브덕션 12~20회)은 그 상한을 그대로 둔다.
export const GOALS = { hypertrophy: '근육량 늘리기', strength: '더 강해지기', endurance: '근지구력' };
export function goalRange(goal, base) {
  const [lo, hi] = base.range || [8, 12];
  if ((base.measure || 'reps') !== 'reps') return { range: [lo, hi], rest: base.rest || 90 };
  if (goal === 'strength' && base.compound) return { range: hi <= 8 ? [Math.max(3, lo - 2), Math.max(5, hi - 2)] : [5, 8], rest: Math.max(base.rest || 90, 180) };
  // 근지구력에서도 반복을 덜 늘리는 운동은 카탈로그의 enduranceRange 를 쓴다(프리 스쿼트, 정책 14절).
  if (goal === 'endurance') return { range: base.enduranceRange ? [...base.enduranceRange] : [Math.max(lo, 12), Math.max(hi, 15)], rest: Math.min(base.rest || 90, 75) };
  return { range: [lo, hi], rest: base.rest || 90 };
}

// 카탈로그(또는 사용자 운동) + 사용자 명시 선호 → 운동 프로필. 세션 값은 섞지 않는다.
export function profileFor(state, exerciseId) {
  const base = catalogById(exerciseId) || (state.customExercises || []).find((x) => x.id === exerciseId);
  if (!base) return null;
  const p = state.prefs?.[exerciseId] || {};
  const goal = state.settings?.goal || 'hypertrophy';
  const g = goalRange(goal, base);
  const mode = p.loadMode || base.mode || 'machine';
  const rangeByPref = Array.isArray(p.range) && p.range.length === 2;
  return {
    id: base.id, name: base.name, part: base.part, role: base.role,
    primary: base.primary || [], secondary: base.secondary || [], ...(base.focus ? { focus: base.focus } : {}),
    ...(base.stretches ? { stretches: base.stretches } : {}),
    sets: base.sets || 2,
    range: rangeByPref ? [...p.range] : [...g.range],
    // 범위가 바뀐 뒤 첫 처방의 안내에 쓴다: 목표 때문에 바뀌었는지, 사용자가 운동별로 정했는지
    goal, rangeByPref,
    rest: Number.isFinite(+p.rest) && p.rest !== null ? +p.rest : g.rest,
    inc: Number.isFinite(+p.increment) && p.increment !== null ? +p.increment : (base.inc ?? 0),
    start: +base.start || 0,
    ladder: ladderOf(base, mode),
    mode,
    unilateral: p.unilateral ?? !!base.unilateral,
    compound: !!base.compound,
    measure: base.measure || 'reps',
    equipment: base.equipment || 'none',
    priority: base.priority || 50,
    risk: base.risk || null,
    kneeling: !!base.kneeling,
    axial: !!base.axial,
    backDay: !!base.backDay,
    manualOnly: !!base.manualOnly,
    alternating: !!base.alternating,
    why: base.why || '사용자 추가 운동',
    cue: base.cue || '',
    custom: !catalogById(exerciseId),
  };
}

// 헬스장의 실제 무게 눈금. 덤벨 1개당 운동은 모두 덤벨 눈금을 쓴다.
export function ladderOf(base, mode) {
  if (base?.ladder) return LADDERS[base.ladder] || null;
  return mode === 'per_dumbbell' ? LADDERS.dumbbell : null;
}

// 다음 눈금이 평소 증량보다 크고 지금 무게의 15%를 넘게 무거우면 한 번에 올리지 않는다(덤벨 20 → 26 은 30%).
// 그 무게로 반복을 상한보다 JUMP.extra 회까지 늘려 간 뒤에 올린다. 덤벨 무게가 듬성듬성할 때 흔히 쓰는 방법이다(정책 2절).
export const JUMP = { ratio: 0.15, extra: 5 };
export function bigJump(w, g) {
  if (!g?.ladder?.length || !(w > 0)) return null;
  const next = stepW(w, 1, g);
  const inc = +(g.inc ?? g.increment) || 0;
  return next > w && next - w > inc && (next - w) / w > JUMP.ratio ? next : null;
}

// ---------- 기준일 (코칭 정책 21절) ----------
// 깊이나 자세를 바꿔 예전 무게와 비교할 수 없게 된 운동은 prefs[id].since 날짜부터 다시 잰다.
// 그 전 기록은 기록 화면과 리포트에 남고, 처방과 무거운 날 추정, 워밍업 학습, 가벼운 날 감지에서만 빠진다.
export function baselineSince(state, exerciseId) {
  const d = state.prefs?.[exerciseId]?.since;
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}
// 이 운동의 처방에 쓸 수 있는 기록인지 (같은 운동이고 기준일 이후).
export function usableRecord(state, exerciseId) {
  const since = baselineSince(state, exerciseId);
  return (p) => p.exerciseId === exerciseId && (!since || p.date >= since);
}
// 기준일 뒤 첫 처방이면 예전 기록을 왜 안 쓰는지 앞에 붙인다. 예전 기록이 없으면 그냥 첫 기록이라 그대로 둔다.
function withBaselineNote(state, exerciseId, rx) {
  const since = baselineSince(state, exerciseId);
  if (!since || !['first', 'heavy_first'].includes(rx.kind)) return rx;
  if (!(state.performance || []).some((p) => p.exerciseId === exerciseId && p.date < since)) return rx;
  const [, m, d] = since.split('-').map(Number);
  return { ...rx, note: `${m}/${d}부터 깊이나 자세를 바꿔 다시 재는 운동이라, 그 전 기록은 처방에 쓰지 않습니다. ${rx.note}` };
}

// 트레이너가 도와준 세트(assisted)를 뺀 기록 (코칭 정책 18절). 혼자 든 무게가 아니라 처방에 쓰지 않는다.
// 혼자 한 본세트가 하나도 없으면 null: 그 기록은 건너뛰고 앞선 기록에서 잇는다. 주간 볼륨과 기록 화면에는 그대로 남는다.
// 표시는 운동 메모를 보고 PC 에서 data.json 의 세트에 넣는다(운동 중 버튼을 늘리지 않는다).
export function soloRecord(p) {
  if (!(p.sets || []).some((z) => z.assisted)) return p;
  const sets = p.sets.filter((z) => !z.assisted);
  return sets.some((z) => z.done && z.type === 'main') ? { ...p, sets } : null;
}

// 이 운동의 처방에 쓸 수 있는 기록을 최근 것부터. 같은 날이면 나중에 저장한 기록이 먼저다.
function recordsNewestFirst(state, exerciseId) {
  const ok = usableRecord(state, exerciseId);
  return (state.performance || []).map((p, i) => ({ p, i }))
    .filter(({ p }) => ok(p))
    .sort((a, b) => b.p.date.localeCompare(a.p.date) || b.i - a.i)
    .map((x) => soloRecord(x.p)).filter(Boolean);
}

// heavy: undefined → 전부, false → 평소 기록만, true → 무거운 날 기록만.
// 평소 처방(더블 프로그레션)은 무거운 날 기록을 보지 않는다: 3~5회 톱세트가 "하한 미달"로 읽혀 감량 처방이 나오지 않게.
export function lastPerformance(state, exerciseId, { heavy } = {}) {
  const xs = recordsNewestFirst(state, exerciseId).filter((p) => heavy === undefined || !!p.heavy === heavy);
  return preferNormal(xs)[0] || null;
}

// ---------- 가볍게 한 날 (코칭 정책 16절) ----------
// 일부러 낮춘 날(회복이나 근육통)의 기록은 실력이 아니라 선택이다. 처방은 그 날을 건너뛰고 직전 평소 기록에서 잇는다.
// 기록, 주간 볼륨, 리포트 세트 수에는 그대로 남는다. 가벼운 기록밖에 없으면 그것이라도 쓴다.
export const LIGHT = { ratio: 0.85, share: 0.5 };
// 시작할 때 고른 가벼운 날(회복) 처방: 평소 처방 무게의 65%, 운동마다 2세트, 목표 반복은 범위 하한(4회 이상 남김).
export const RECOVERY = { pct: 0.65, sets: 2, rir: 4 };

// 오늘 할 부위의 근육통이 '꽤 있음'(2) 이상이면 시작할 때 가벼운 날을 제안한다. core 는 묻지 않는다. 전신은 상체와 하체 중 더 아픈 쪽.
export function recoverySuggested(check, part) {
  const d = part === 'full' ? Math.max(Number(check?.lowerDoms) || 0, Number(check?.upperDoms) || 0)
    : part === 'lower' ? check?.lowerDoms : ['push', 'pull'].includes(part) ? check?.upperDoms : 0;
  return Number(d) >= 2;
}

export function recoveryRx(profile, rx) {
  const [lo] = profile.range;
  const u = unitWord(profile);
  const tail = `${RECOVERY.rir}${u} 이상 남기고 멈추세요.`;
  if (rx.weight === null || rx.weight === undefined || isAssist(profile.mode) || profile.mode === 'bodyweight') {
    return { ...rx, reps: lo, kind: 'recovery', note: `가볍게 한 날: ${lo}${u}만 하고 ${tail}` };
  }
  const w = Math.max(profile.start || 0, snapW(rx.weight * RECOVERY.pct, profile, 'floor'));
  return { ...rx, weight: w, reps: lo, kind: 'recovery', note: `가볍게 한 날: 평소 처방 ${rx.weight}kg의 약 ${Math.round(RECOVERY.pct * 100)}%인 ${w}kg로 ${lo}${u}. ${tail}` };
}

// 시작할 때 '강도: 가볍게'(피곤한 날): 세트를 줄이고(plan.js) 무게도 약 10% 낮춘다. 반복 목표는 그대로라 여유가 더 남는다.
// 컨디션 자동 조절 도구들이 3~10% 를 쓴다(정책 16절). 근육통 때의 가볍게 한 날(65%)보다는 훨씬 덜 낮춘다.
export const EASY = { pct: 0.9 };

export function easyRx(profile, rx) {
  if (rx.weight === null || rx.weight === undefined || isAssist(profile.mode) || profile.mode === 'bodyweight' || !(profile.inc > 0)) return rx;
  const w = Math.max(profile.start || 0, Math.min(snapW(rx.weight * EASY.pct, profile), stepW(rx.weight, -1, profile)));
  if (w >= rx.weight) return rx;
  // 평소 처방 문구("30kg 유지. 반복을 13회로")를 덧붙이면 낮춘 무게와 엇갈린다(10/23 레그컬 메모). 평소 처방은 무게와 반복으로만 적는다.
  const u = unitWord(profile);
  return { ...rx, weight: w, usual: rx.weight, kind: 'easy', note: `강도 가볍게: 평소대로라면 ${rx.weight}kg × ${rx.reps}${u}인데, 오늘은 한 단계 낮춘 ${w}kg로 ${rx.reps}${u}. 반복 목표는 그대로라 여유가 더 남습니다.` };
}

// 가볍게 한 기록(light)은 처방에서 건너뛴다(정책 16절). 다만 낮춘 무게에서도 더 못 할 때까지 갔거나(남은 반복 0)
// 그때 목표 하한에 못 미쳤으면, 선택으로 낮춘 날이 아니라 그날 낸 힘을 잰 기록이라 평소 기록으로 읽는다.
// 11/30 불가리안: '가볍게' 16kg × 12회의 마지막 세트가 남은 반복 0이었는데, 건너뛰자 다음 처방이 18kg × 12회로 올라갔다.
export function lightButMaxed(p) {
  if (!p?.light) return false;
  const main = (p.sets || []).filter((z) => z.done && z.type === 'main' && setReps(z) !== null);
  const lo = Array.isArray(p.range) ? p.range[0] : null;
  return main.some((z) => z.rir === 0) || (lo !== null && main.some((z) => setReps(z) < lo));
}
const usualRecord = (p) => !p.light || lightButMaxed(p);

export function preferNormal(xs) {
  const n = xs.filter(usualRecord);
  return n.length ? n : xs;
}

const topWeight = (sets) => {
  const ws = (sets || []).filter((z) => z.done && z.type === 'main' && typeof z.weight === 'number' && z.weight > 0).map((z) => z.weight);
  return ws.length ? Math.max(...ws) : null;
};

// 진행 중 세션이 평소보다 확실히 가벼운지. 비교할 수 있는 운동(무게를 단 운동이고 이전 평소 기록이 있음) 중
// 절반 이상이 직전 평소 기록 최고 무게의 85% 미만이면 suggest. 실패 뒤 감량 처방(약 90%)은 걸리지 않는 선이다.
// 반환: { suggest, lighter: [{ exerciseId, name, was, now }], compared }
export function lighterThanUsual(state, session = state.session) {
  const lighter = [];
  let compared = 0;
  for (const e of session?.exercises || []) {
    if (e.heavy || e.loadMode === 'assist' || e.loadMode === 'bodyweight') continue;
    const now = topWeight(e.sets);
    if (now === null) continue;
    // 처방과 같은 기준(usualRecord)으로 비교한다. 다르면 처방대로 한 무게를 "평소보다 가볍다"고 물을 수 있다.
    const prev = recordsNewestFirst(state, e.exerciseId).find((p) => usualRecord(p) && !p.heavy && p.date <= session.date);
    // 목표를 바꿔 반복 범위가 달라졌으면 무게가 내려간 것이 당연하다. 가벼운 날로 묻지 않는다(11/23 근지구력으로 바꾼 날).
    if (prev && rangeChanged(prev.range, e.range)) continue;
    const was = prev && topWeight(prev.sets);
    if (!was) continue;
    compared++;
    if (now < was * LIGHT.ratio) lighter.push({ exerciseId: e.exerciseId, name: e.name, was, now });
  }
  return { suggest: compared > 0 && lighter.length / compared >= LIGHT.share, lighter, compared };
}

const isAssist = (mode) => mode === 'assist';
const unitWord = (profile) => (profile.measure === 'seconds' ? '초' : '회');
const STRETCH_FIRST = 45;
// 기록에 남은 반복 범위가 지금 범위와 다른지. 범위가 적히지 않은 옛 기록은 같다고 본다.
export function rangeChanged(old, cur) {
  return Array.isArray(old) && old.length === 2 && Array.isArray(cur) && (old[0] !== cur[0] || old[1] !== cur[1]);
}

// ---------- 반복 범위가 바뀐 뒤 첫 처방 (코칭 정책 14절) ----------
// 설정의 목표나 운동별 범위를 바꾸면 지난 기록의 반복은 예전 범위로 한 것이라, 새 하한에 못 미쳐도 실패가 아니다.
// 11/23 근지구력으로 바꾼 날 "지난번 60kg에서 목표 최소 12회에 못 미쳐 낮춥니다"가 나왔다(세션 메모).
// 지난 마지막 본세트로 힘을 추정해(Epley, 남은 반복 포함) 새 하한을 2회쯤 남기고 할 수 있는 무게로 잡고 눈금에 맞춰 내린다.
// 마지막 세트는 느낌 질문으로 남은 반복을 아는 세트라 쓴다. assist 는 보조로 힘을 추정할 수 없어 보조를 한 단계 늘린다.
export const RANGE_SHIFT = { rir: 2 };
function rangeChangeRx(profile, last, weighted) {
  const [lo, hi] = profile.range;
  const [a, b] = last.range;
  const u = unitWord(profile);
  const why = profile.rangeByPref
    ? `반복 범위를 ${a}~${b}${u}에서 ${lo}~${hi}${u}로 바꿨습니다.`
    : `설정한 목표(${GOALS[profile.goal] || GOALS.hypertrophy})에 맞춰 반복 범위가 ${a}~${b}${u}에서 ${lo}~${hi}${u}로 바뀌었습니다.`;
  const reps = profile.alternating ? lo + (lo % 2) : lo;
  const z = weighted[weighted.length - 1];
  const step = profile.inc > 0 ? profile.inc : 0;
  if (isAssist(profile.mode)) {
    const W = z.weight;
    const w = Math.max(roundTo(W * 1.1, step || 0.5, 'ceil'), W + step);
    return { weight: w, reps, kind: 'range_change', note: `${why} 지난번 보조 ${W}kg보다 한 단계 늘린 ${w}kg로 ${reps}${u}부터 합니다. 첫 세트로 보조를 맞추세요.` };
  }
  const r = setReps(z);
  const rir = setRir(z, last) ?? 1;
  const e = z.weight * (1 + Math.min(20, r + rir) / 30);
  let w = Math.max(profile.start || 0, snapW(e / (1 + (reps + RANGE_SHIFT.rir) / 30), profile, 'floor'));
  if (!(w > 0)) w = Math.min(z.weight, step || z.weight);
  const can = `${reps}${u}를 ${RANGE_SHIFT.rir}${u}쯤 남기고 할 수 있는`;
  const tail = w < z.weight ? `${can} ${w}kg로 낮춥니다.` : w > z.weight ? `${can} ${w}kg로 올립니다.` : `${can} 무게도 ${w}kg라 그대로 둡니다.`;
  return { weight: w, reps, kind: 'range_change', note: `${why} 지난번 ${z.weight}kg × ${r}${u}로 힘을 추정해, ${tail}` };
}

// ---------- 세트 중간에 낮춘 무게 (코칭 정책 2절) ----------
// 목표 하한을 채운 세트 다음에 무게를 낮췄으면(assist 는 보조를 늘렸으면) 앞 무게가 그날 맞지 않았다는 사용자의 판단이다.
// 처방은 마지막으로 낮춘 세트부터 본다(11/9 어브덕션 메모: 85kg가 고관절에 아파 70kg로 낮췄는데 다음 처방이 다시 85kg였다).
// 하한에 못 미친 세트 다음의 감량은 앱이 남은 세트를 자동으로 낮춘 것일 수 있어(정책 3절) 따지지 않는다.
// 피곤한 날 기록(tired)은 예외다. 그날의 조정이라 처음 낮추기 전 세트로 처방한다(beforeLowering, 12/3 사용자 결정).
// sets: 완료한 본세트(반복이 적힌 것)만. 반환: { sets, from, to }, 낮추지 않았으면 from 과 to 가 null.
function loweredAt(profile, sets) {
  const [lo] = profile.range;
  const assist = isAssist(profile.mode);
  const at = [];
  for (let i = 1; i < sets.length; i++) {
    const a = sets[i - 1], b = sets[i];
    if (typeof a.weight !== 'number' || typeof b.weight !== 'number' || setReps(a) < lo) continue;
    if (assist ? b.weight > a.weight : b.weight < a.weight) at.push(i);
  }
  return at;
}

export function afterLowering(profile, sets) {
  const at = loweredAt(profile, sets);
  if (!at.length) return { sets, from: null, to: null };
  const i = at[at.length - 1];
  return { sets: sets.slice(i), from: sets[i - 1].weight, to: sets[i].weight };
}

// 처음 낮추기 전까지의 세트. 낮추지 않았으면 그대로 돌려준다.
export function beforeLowering(profile, sets) {
  const at = loweredAt(profile, sets);
  return at.length ? sets.slice(0, at[0]) : sets;
}

// 다음 처방. 반환: { weight, reps, kind, note }
export function prescribe(profile, last) {
  const [lo, hi] = profile.range;
  const u = unitWord(profile);
  // 양쪽을 번갈아 하는 운동은 합계로 세므로 목표를 짝수로 잡는다(10/11 바이시클 크런치 메모: 23회는 할 수 없다).
  const even = (r) => (profile.alternating ? Math.min(hi - (hi % 2), Math.max(lo + (lo % 2), Math.ceil(r / 2) * 2)) : r);
  const main = (last?.sets || []).filter((s) => s.done && s.type === 'main' && setReps(s) !== null);
  // 스트레칭(정책 22절): 시간을 늘려 가지 않는다. 지난번에 버틴 시간을 범위 안에서 그대로 쓰고, 처음이면 45초.
  if (profile.role === 'stretch') {
    const reps = main.length ? clamp(Math.min(...main.map(setReps)), lo, hi) : STRETCH_FIRST;
    return { weight: null, reps, kind: 'stretch', note: `${reps}초씩${profile.unilateral ? ' 좌우' : ''}. 당기는 느낌은 있지만 아프지 않은 곳에서 멈추고, 숨을 쉬며 버팁니다. 반동은 주지 않습니다.` };
  }
  if (!main.length) {
    return { weight: null, reps: even(hi > lo ? Math.round((lo + hi) / 2) : lo), kind: 'first', note: `첫 기록: 가볍다 싶은 무게부터 적고 해 보세요. 세트를 마치면 어땠는지 묻고, 가벼웠으면 그 세트는 워밍업으로 돌리고 올립니다. 찾는 무게는 목표 ${lo}~${hi}${u}에서 2~3${u} 여유가 남는 무게.` };
  }
  const low = afterLowering(profile, main);
  // 피곤함을 고르고 통증은 없다고 한 날(tired) 낮춘 무게는 그날의 조정이다. 한 번 못 채운 날로 무게를 내리지 않는다
  // (12/1 랫풀다운: 42.5kg × 12회 두 세트 뒤 마지막만 35kg, 다음 처방이 35kg로 내려갔다. 정책 2절).
  if (low.from !== null && last.tired) {
    const rx = prescribe(profile, { ...last, sets: beforeLowering(profile, main) });
    return { ...rx, note: `지난번은 피곤한 날이라 중간에 무게를 낮춘 세트는 빼고 잡았습니다. ${rx.note}` };
  }
  if (low.from !== null) {
    const rx = prescribe(profile, { ...last, sets: low.sets });
    const why = isAssist(profile.mode)
      ? `지난번에 보조를 ${low.from}kg에서 ${low.to}kg로 늘렸으니 늘린 보조부터 잇습니다.`
      : `지난번에 ${low.from}kg에서 ${low.to}kg로 낮췄으니 낮춘 무게부터 잇습니다.`;
    return { ...rx, note: `${why} ${rx.note}` };
  }
  const hard = last.effort === 'hard';
  const weighted = main.filter((s) => s.weight !== null);
  if (!weighted.length) {
    const minR = Math.min(...main.map(setReps));
    if (minR >= hi) return { weight: null, reps: hi, kind: 'bw_top', note: `지난번 모든 세트에서 ${hi}${u}를 채웠습니다. 세트를 하나 늘리거나 추가 중량을 고려하세요.` };
    const reps = even(clamp(hard ? minR : minR + (profile.alternating ? 2 : 1), lo, hi));
    const side = profile.alternating ? `, 한쪽 ${reps / 2}${u}씩` : '';
    return { weight: null, reps, kind: 'hold', note: `지난번 가장 적게 한 세트가 ${minR}${u}여서 이번 목표는 ${reps}${u}${side}입니다.` };
  }
  const qualifying = weighted.filter((s) => setReps(s) >= lo);
  const step = profile.inc > 0 ? profile.inc : 0;
  // 범위가 바뀌어 새 하한에 못 미친 것이면 실패로 읽지 않고 힘을 추정해 새 범위에 맞춘다.
  // 새 범위 안이나 위면 아래 더블 프로그레션이 그대로 맞는다(레그컬 13회는 새 범위 12~15회 안이다).
  if (!qualifying.length && profile.measure !== 'seconds' && rangeChanged(last.range, profile.range)) return rangeChangeRx(profile, last, weighted);
  if (!qualifying.length) {
    // 목표 하한을 한 세트도 못 채움 → 약 10% 감량 (assist 는 보조 증가)
    const W = isAssist(profile.mode) ? Math.min(...weighted.map((s) => s.weight)) : Math.max(...weighted.map((s) => s.weight));
    let w;
    if (isAssist(profile.mode)) w = Math.max(roundTo(W * 1.1, step || 0.5, 'ceil'), W + step);
    else w = Math.max(profile.start || 0, Math.min(snapW(W * 0.9, profile, 'floor'), (step || profile.ladder) ? stepW(W, -1, profile) : W));
    if (!isAssist(profile.mode) && w >= W) {
      return { weight: W, reps: lo, kind: 'hold', note: `${W}kg가 이 기구의 가장 가벼운 칸이라 더 낮출 수 없습니다. 같은 무게로 ${lo}${u}를 목표로 하세요.` };
    }
    return { weight: w, reps: lo, kind: 'decrease', note: `지난번 ${W}kg에서 목표 최소 ${lo}${u}에 못 미쳐 ${w}kg로 낮춥니다.` };
  }
  // 작업 중량: 하한 이상을 채운 세트 중 가장 무거운(assist 는 가장 가벼운 보조) 중량
  const W = isAssist(profile.mode) ? Math.min(...qualifying.map((s) => s.weight)) : Math.max(...qualifying.map((s) => s.weight));
  const atW = weighted.filter((s) => s.weight === W);
  const minR = Math.min(...atW.map(setReps));
  const jump = isAssist(profile.mode) ? null : bigJump(W, profile);
  const top = jump ? hi + JUMP.extra : hi;
  if (minR >= top && !hard && step > 0) {
    const w = isAssist(profile.mode) ? Math.max(0, roundTo(W - step, step)) : stepW(W, 1, profile);
    return { weight: w, reps: lo, kind: 'increase', note: isAssist(profile.mode) ? `지난번 ${W}kg 보조로 상한을 채워 보조를 ${w}kg로 줄이고 ${lo}${u}부터 합니다.` : `지난번 ${W}kg로 모든 세트 ${hi}${u}를 채워 ${w}kg로 올리고 ${lo}${u}부터 합니다.` };
  }
  const reps = clamp(hard ? minR : minR + 1, lo, top);
  const why = hard ? '지난번이 한계였으니 같은 반복을 여유 있게 합니다.' : `반복을 ${reps}${u}로 하나 늘립니다.`;
  if (jump && minR >= hi) {
    return { weight: W, reps, kind: 'hold', note: `다음 무게 ${jump}kg는 ${W}kg보다 ${Math.round((jump / W - 1) * 100)}% 무거워 한 번에 올리지 않습니다. ${W}kg로 ${top}${u}까지 늘린 뒤 올립니다. ${why}` };
  }
  return { weight: W, reps, kind: 'hold', note: `${W}kg 그대로, ${why}` };
}

// 워밍업 행 (코칭 정책 6절). level: 'heavy' | 'full' | 'short' | 'none'
// heavy: 무거운 날 톱세트 앞. full 보다 한 단계 더 올려 톱세트 무게에 몸을 맞춘다.
// learned: 지난번 사용자가 고친 워밍업 비율(learnedWarmups). 고립 운동이라도 사용자가 넣었으면 그대로 만든다.
export function warmupPlan(profile, weight, level, pattern = null) {
  if (weight === null || weight === undefined || profile.mode === 'bodyweight' || profile.mode === 'assist') return [];
  if (level === 'none' || (level !== 'learned' && !profile.compound) || (level === 'learned' && !pattern?.length)) return [];
  const steps = level === 'learned' ? pattern.map((x) => [x.pct, x.reps, x.abs])
    : level === 'heavy' ? [[0.5, 8], [0.7, 5], [0.8, 3], [0.9, 1]] : level === 'full' ? [[0.5, 8], [0.7, 5], [0.85, 3]] : [[0.6, 6], [0.8, 3]];
  const out = [];
  for (const [pct, reps, abs] of steps) {
    // 바벨은 빈 봉(start 20kg)보다 가벼울 수 없다(12/12 오버헤드프레스 메모: 본세트 25kg 앞 워밍업이 15kg로 나왔다).
    const w = Math.max(profile.start || 0, abs ?? snapW(weight * pct, profile, 'round', 2.5));
    if (w > 0 && w < weight && !out.some((x) => x.weight === w)) out.push({ weight: w, reps });
  }
  return out;
}

// 사용자가 워밍업을 고치거나 더했으면 다음에도 같은 모양으로 (10/21 메모: 워밍업은 늘 비슷하게 한다).
// 가장 최근 평소나 가벼운 날 기록(무거운 날 제외)에서 손댄 워밍업이 하나라도 있으면, 그 기록의 워밍업 전부를
// 첫 본세트 무게에 대한 비율과 반복으로 돌려준다. 무게 찾기에서 워밍업으로 돌린 세트(found)는 시험 무게라 뺀다.
// 가장 가벼운 워밍업은 비율 대신 그 무게(abs) 그대로 둔다: 빈 봉(20kg)이나 가장 가벼운 칸으로 시작하는 습관이라
// 본세트가 줄었다고 봉보다 가벼워지면 안 된다.
export function learnedWarmups(state, exerciseId) {
  const rec = recordsNewestFirst(state, exerciseId).find((p) => !p.heavy);
  const main = rec?.sets.find((z) => z.done && z.type === 'main' && z.weight > 0)?.weight;
  const warm = (rec?.sets || []).filter((z) => z.done && z.type === 'warmup' && !z.found);
  if (!main || !warm.some((z) => z.touched)) return null;
  const pattern = warm.filter((z) => z.weight > 0 && z.weight < main && z.reps > 0).sort((a, b) => a.weight - b.weight)
    .map((z, i) => ({ pct: z.weight / main, reps: z.reps, ...(i === 0 ? { abs: z.weight } : {}) }));
  return pattern.length ? pattern : null;
}

// ---------- 무거운 날 (근력 중심) ----------
// RTS식 톱세트 + 백오프 (docs/research/strength_day_proposal.md, 2026-10-01 사용자 결정 A·B·C 모두 권장안).
// 휴식(초)은 하체 rest, 상체 restUpper 다(정책 10절, 24절). 11/12 랫풀다운과 11/14 오버헤드프레스는 2분 안팎을 쉬고도
// 톱세트와 백오프를 채웠고 PT 쌤은 그것도 길다고 했다. 하체 스쿼트는 10/1에 3~6분을 쉬었다.
export const HEAVY = { top: [3, 5], target: 4, rir: 2, backoffPct: 0.9, backoff: [5, 6], rest: 240, restUpper: 180 };
const HEAVY_MODES = ['total', 'per_side', 'plates', 'per_dumbbell', 'machine'];

// 무거운 날을 적용할 수 있는 운동: 중량을 다는 복합 운동, 반복으로 세는 것.
// 허리 날 운동(backDay, 고블릿 박스 스쿼트)은 뺀다. 허리가 불편한 날 3~5회 톱세트를 들게 하는 것은 그날 계획의 목적과 반대이고,
// 덤벨 하나를 가슴 앞에 드는 운동이라 무게를 그만큼 올릴 수도 없다(정책 23절, 12/4).
export function heavyEligible(profile) {
  return !!profile && profile.compound && !profile.backDay && HEAVY_MODES.includes(profile.mode) && profile.measure !== 'seconds';
}

// 추정 1RM (Epley + 남은 반복). RIR 을 모르면 1 로 본다(보수적으로 낮게 잡는다).
export function estimate1RM(weight, reps, rir = null) {
  if (!(weight > 0) || !(reps > 0) || reps > 12) return null;
  return weight * (1 + (reps + (rir ?? 1)) / 30);
}

const setRir = (z, rec) => z.rir ?? (rec?.effort && z === lastMainOf(rec) ? EFFORT_RIR[rec.effort] : null);
function lastMainOf(rec) { return [...(rec.sets || [])].reverse().find((x) => x.done && x.type === 'main') || null; }

// 톱세트 처방. perfs: 이 운동의 기록 전체.
// 지난 무거운 날이 있으면 그 톱세트로 진행(쉬웠으면 한 단계 올림, 아니면 유지),
// 없으면 최근 평소 기록 3개에서 추정 1RM 을 구해 4회, RIR 2 무게를 잡는다.
export function heavyPrescribe(profile, state) {
  const all = preferNormal(recordsNewestFirst(state, profile.id));
  const lastHeavy = all.find((p) => p.heavy);
  const topOf = (p) => (p.sets || []).find((z) => z.done && z.heavy === 'top' && z.weight !== null && setReps(z) !== null);
  const t = lastHeavy && topOf(lastHeavy);
  if (t) {
    const reps = setReps(t);
    const rir = setRir(t, lastHeavy) ?? HEAVY.rir;
    const up = rir >= 3 || (reps >= HEAVY.top[1] && rir >= HEAVY.rir);
    const w = up ? stepW(t.weight, 1, profile, 2.5) : t.weight;
    return { weight: w, reps: HEAVY.target, kind: up ? 'heavy_up' : 'heavy_hold',
      note: up ? `지난 무거운 날 ${t.weight}kg × ${reps}회가 여유 있었습니다. ${w}kg로 ${HEAVY.top[0]}~${HEAVY.top[1]}회, 2회 남기고 멈추세요.`
        : `지난 무거운 날 ${t.weight}kg × ${reps}회. 같은 무게로 ${HEAVY.top[0]}~${HEAVY.top[1]}회, 2회 남기고 멈추세요.` };
  }
  let best = null;
  for (const p of all.filter((x) => !x.heavy).slice(0, 3)) {
    for (const z of (p.sets || []).filter((x) => x.done && x.type === 'main')) {
      const e = estimate1RM(z.weight, setReps(z), setRir(z, p));
      if (e && (!best || e > best.e)) best = { e, z };
    }
  }
  if (!best) {
    return withBaselineNote(state, profile.id, { weight: null, reps: HEAVY.target, kind: 'heavy_first', note: `첫 무거운 날: 워밍업으로 무게를 올려 가며 ${HEAVY.target}회를 2회 남기고 할 수 있는 무게를 찾으세요.` });
  }
  const w = snapW(best.e / (1 + (HEAVY.target + HEAVY.rir) / 30), profile, 'round', 2.5);
  return { weight: w, reps: HEAVY.target, kind: 'heavy_est',
    note: `최근 ${best.z.weight}kg × ${setReps(best.z)}회 기준 추정. ${w}kg로 ${HEAVY.top[0]}~${HEAVY.top[1]}회, 2회 남기고 멈추세요. 깊이·자세는 평소와 같게.` };
}

// g: 운동 프로필이나 세션 운동(눈금 inc, start, ladder).
export function backoffWeight(topWeight, g, pct = HEAVY.backoffPct) {
  if (topWeight === null || topWeight === undefined) return null;
  return snapW(topWeight * pct, g, 'round', 2.5);
}

// ---------- 운동 순서 (선행 피로) ----------
// 같은 조건(앞 피로 있음/없음)의 최근 기록을 고른다. 없으면 가장 최근 기록과 함께 조건 차이(shift)를 돌려준다.
// 조건을 모르는 옛 기록은 어느 쪽과도 같다고 보지 않는다 (shift 없이 그대로 쓴다).
// grip 을 주면 같은 그립 기록만 본다. 그 그립 기록이 없으면 다른 그립 기록을 쓰되 otherGrip 으로 알린다.
export function recordForOrder(state, exerciseId, cls, grip = null) {
  const all = preferNormal(recordsNewestFirst(state, exerciseId).filter((p) => !p.heavy));
  const same = grip ? all.filter((p) => gripOf(p) === grip) : all;
  const otherGrip = grip && !same.length && all.length ? gripOf(all[0]) : null;
  const xs = same.length ? same : all;
  const r = pickByOrder(xs, cls);
  return { ...r, otherGrip };
}

// 같은 조건 기록이라도 가장 최근 기록보다 ORDER.maxGapDays 넘게 오래됐으면 쓰지 않는다. 그사이 깊이나 실력이 바뀌었을 수 있다.
// 11/9 와 11/23 스미스 스쿼트는 가장 최근 기록 대신 깊이를 바꾸기 전인 10/1 기록(30kg × 9)을 골라 30kg가 두 번 나왔다.
const dayNo = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
function pickByOrder(xs, cls) {
  const latest = xs[0] || null;
  if (!cls || !latest) return { rec: latest, shift: null };
  const same = xs.slice(0, ORDER.lookback).find((p) => fatigueClass(p.prefatigue) === cls && dayNo(latest.date) - dayNo(p.date) <= ORDER.maxGapDays);
  if (same) return { rec: same, shift: null };
  const lc = fatigueClass(latest.prefatigue);
  return { rec: latest, shift: lc && lc !== cls ? `${lc}>${cls}` : null };
}

// 순서를 반영한 처방. pf: 오늘 이 운동 앞에서 같은 근육을 할 세트 수.
// - 지난번은 지친 상태, 오늘은 먼저: 지난번 미달을 퇴보로 읽지 않고 첫 세트(가장 덜 지친 세트) 기준으로 잡는다.
// - 지난번은 먼저, 오늘은 지친 상태: 무게는 그대로 두고 목표 반복을 낮춘다. 증량 처방은 미룬다.
export function prescribeForOrder(profile, state, pf, grip = null) {
  const { rec, shift, otherGrip } = recordForOrder(state, profile.id, fatigueClass(pf), grip);
  const rx = withBaselineNote(state, profile.id, orderAdjusted(profile, rec, shift, pf));
  if (!otherGrip) return rx;
  const from = gripById(profile.id, otherGrip)?.short || '다른 그립';
  return { ...rx, kind: rx.kind === 'first' ? 'first' : 'grip_change', note: `이 그립은 첫 기록입니다. 지난번 ${from} 기록 기준이라, 첫 세트로 무게를 다시 맞추세요. ${rx.note}` };
}

function orderAdjusted(profile, rec, shift, pf) {
  const rx = prescribe(profile, rec);
  // 범위가 바뀐 뒤 첫 처방은 새 하한을 목표로 힘을 추정한 값이라 순서 보정을 얹지 않는다.
  // 첫 세트 기준으로 고치면 예전 범위의 무거운 무게가 새 하한 반복으로 돌아온다.
  if (!shift || rx.kind === 'first' || rx.kind === 'stretch' || rx.kind === 'range_change' || isAssist(profile.mode)) return { ...rx, shift: null };
  const [lo, hi] = profile.range;
  const u = unitWord(profile);
  if (shift === 'fatigued>fresh') {
    // 첫 세트도 세트 중간에 낮춘 뒤의 세트에서 고른다. 아파서 내려놓은 무게로 되돌아가지 않게. 피곤한 날 기록은 맨 앞 세트.
    const done = (rec.sets || []).filter((z) => z.done && z.type === 'main' && setReps(z) !== null);
    const first = (rec.tired ? done : afterLowering(profile, done).sets)[0];
    if (!first || rx.kind === 'increase' || rx.kind === 'bw_top') return { ...rx, shift };
    const r = clamp(setReps(first), lo, hi);
    const better = (first.weight ?? 0) > (rx.weight ?? 0) || ((first.weight ?? 0) === (rx.weight ?? 0) && r > rx.reps);
    if (!better) return { ...rx, shift };
    return { weight: first.weight ?? null, reps: r, kind: 'hold', shift,
      note: `지난번은 앞에서 같은 근육을 ${rec.prefatigue}세트 한 뒤라 낮게 나왔을 수 있습니다. 첫 세트(${first.weight !== null && first.weight !== undefined ? `${first.weight}kg × ` : ''}${setReps(first)}${u}) 기준으로 ${r}${u}.` };
  }
  // fresh>fatigued
  let weight = rx.weight, reps = Math.max(lo, rx.reps - ORDER.repCut);
  if (rx.kind === 'increase' && weight !== null) { weight = stepW(weight, -1, profile); reps = Math.max(lo, hi - ORDER.repCut); }
  if (rx.kind === 'bw_top') reps = Math.max(lo, hi - ORDER.repCut);
  return { weight, reps, kind: 'order_cut', shift,
    note: `오늘은 앞에서 같은 근육을 ${pf}세트 한 뒤입니다. ${weight !== null ? `무게(${weight}kg)는 그대로 두고 ` : ''}목표를 ${reps}${u}로 낮춰 잡았습니다(먼저 했던 지난 기록 기준). 더 되면 더 하세요.` };
}
