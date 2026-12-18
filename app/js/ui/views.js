// 상태 → HTML. 이벤트는 data-action 속성으로만 연결한다 (main.js 의 actions 가 위임 처리).
import { esc, escText, iconSvg, nw, joinMeta } from './dom.js';
import { PART_LABEL, PART_MUSCLES, FULL_PARTS, LOAD_MODES, EQUIPMENT, MUSCLE_LABEL, MUSCLE_BUDGET, ALL_CATALOG, catalogById, slotName, EMPHASIS, hasEquipment, isStretch } from '../core/catalog.js';
import { recommendPart, explainRecommendation, keptMains, josa, daysSince, muscleSets, missingCoreSlots, effectiveCheck, checkConfirmed, todaysHistory, sessionParts, partSetsOf } from '../core/plan.js';
import { countWorkSets, timerSeconds, findWeightPending } from '../core/session.js';
import { noticePlan } from '../core/notice.js';
import { phaseLabel } from './hold.js';
import { EFFORT_LABEL, EFFORTS } from '../core/schema.js';
import { EVIDENCE, POLICY_NOTE } from '../core/evidence.js';
import { guideFor } from '../core/guide.js';
import { gripById, gripArm } from '../core/grips.js';
import { gripArt } from './gripart.js';
import { bodyMap } from './bodymap.js';
import { exerciseImages, MEDIA_CREDIT } from '../core/media.js';
import { renderReport } from './report.js';
import { HEAVY, GOALS } from '../core/coach.js';
import { fmtClock, localISODate, parseDateLocal } from '../core/util.js';

const MODE_LABEL = Object.fromEntries(LOAD_MODES);
// 0kg 를 '빈 기구'로 읽는 방식 (원판을 하나도 안 꽂은 상태)
export const EMPTY_OK = ['machine', 'per_side', 'plates'];
const PART_OPTS = ['push', 'pull', 'lower', 'core'];
// 시작 시트에서 고르는 세션 종류. 전신은 부위가 아니라서 최근 부위 칸(PART_OPTS)에는 없다(정책 25절).
const PICK_PARTS = [...PART_OPTS, 'full'];
const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
const slotLabel = slotName;

// ---------- 오늘 (세션 없음) ----------

const ENERGY = [['good', '좋음'], ['normal', '보통'], ['tired', '피곤'], ['very_tired', '매우 피곤']];
const DOMS = [[0, '없음'], [1, '약간'], [2, '꽤 있음'], [3, '심함']];
const PAIN = { none: '없음', shoulder: '어깨', back: '허리', knee: '무릎', ankle: '발목', other: '기타' };
const MINUTES = [30, 45, 60, 75, 90];
export const INTENSITY = { light: '가볍게', normal: '일반', strength: '근력 중심' };
const REC_LABEL = { push: 'Push', pull: 'Pull', lower: 'Lower', core: 'Core', rest: '오늘은 쉬어요', pt: 'PT 날', done: '오늘 운동 완료' };

export function renderToday(state, ui, now = new Date()) {
  if (state.session) return renderSession(state, ui, now);
  const r = recommendPart(state, now);
  if (r.part === 'done') return renderDoneToday(state, now) + renderDashboard(state, now);
  const c = effectiveCheck(state, now);
  const ok = checkConfirmed(state, now);
  const domsL = (v) => DOMS.find((x) => x[0] === +v)?.[1] || '없음';
  const date = ui.newDate || localISODate(now);
  // 항목 사이에서만 꺾는다(320 폭에서 '어깨 / 불편', '근력 / 중심'으로 꺾였다). 긴 안내문은 두 덩어리로 나눠 둔다.
  const summary = [
    c.upperDoms || c.lowerDoms ? `근육통 상체 ${domsL(c.upperDoms)}` : '근육통 없음',
    c.upperDoms || c.lowerDoms ? `하체 ${domsL(c.lowerDoms)}` : null,
    c.pain !== 'none' ? `${PAIN[c.pain]} 불편` : null,
    ok.includes('minutes') ? `${c.minutes}분` : null, ok.includes('intensity') ? INTENSITY[c.intensity] : null,
    !ok.includes('minutes') || !ok.includes('intensity') ? ['시간·강도는', '시작할 때 고릅니다'] : null,
    date !== localISODate(now) ? `${date} 기록` : null,
  ].filter(Boolean);
  const pick = (k, list) => `<option value=""${ok.includes(k) ? '' : ' selected'} disabled>고르기</option>${list.map(([v, l]) => `<option value="${esc(v)}"${ok.includes(k) && String(v) === String(c[k]) ? ' selected' : ''}>${esc(l)}</option>`).join('')}`;
  const reasons = explainRecommendation(state, r, now);
  return `
  <section class="card">
    <h3>오늘 컨디션</h3>
    <div class="row">${ENERGY.map(([v, l]) => `<button class="chip${ok.includes('energy') && c.energy === v ? ' on' : ''}" data-action="energy" data-v="${v}">${l}</button>`).join('')}</div>
    <button class="cond-summary" data-action="toggle-cond" aria-expanded="${ui.condOpen ? 'true' : 'false'}"><span>${joinMeta(summary)}</span><span class="tiny nw">${ui.condOpen ? '접기' : '바꾸기'}</span></button>
    ${ui.condOpen ? `<div class="grid2" style="margin-top:8px">
      <label class="field">상체 근육통<select data-action="check" data-k="upperDoms">${DOMS.map(([v, l]) => opt(v, l, c.upperDoms)).join('')}</select></label>
      <label class="field">하체 근육통<select data-action="check" data-k="lowerDoms">${DOMS.map(([v, l]) => opt(v, l, c.lowerDoms)).join('')}</select></label>
      <label class="field">통증/불편<select data-action="check" data-k="pain">${Object.entries(PAIN).map(([v, l]) => opt(v, l, c.pain)).join('')}</select></label>
      <label class="field">가능 시간<select data-action="check" data-k="minutes">${pick('minutes', MINUTES.map((m) => [m, `${m}분`]))}</select></label>
      <label class="field">오늘 강도<select data-action="check" data-k="intensity">${pick('intensity', Object.entries(INTENSITY))}</select></label>
      <label class="field">운동 날짜<input type="date" data-action="new-date" value="${esc(date)}"></label>
    </div>` : ''}
  </section>
  <section class="card hero">
    <div class="hero-top"><div>
      <div class="title" data-testid="rec-title">${esc(REC_LABEL[r.part])}</div><div class="small hero-note">오늘 추천</div></div>${PART_OPTS.includes(r.part) ? heroMap([r.part]) : ''}</div>
    <ul class="reasons">${reasons.map((x) => `<li>${escText(x)}</li>`).join('')}</ul>
    <div class="hero-actions">
      ${PART_OPTS.includes(r.part) ? `<button class="btn primary" data-action="start" data-part="${r.part}" data-home="${r.home ? 1 : 0}">${r.home ? '집에서 ' : ''}${esc(REC_LABEL[r.part])} 시작</button>` : ''}
      ${r.part === 'pt' ? '<button class="btn primary" data-action="pt">PT 기록</button>' : ''}
      <button class="btn" data-action="start-manual">부위 직접 선택</button>
    </div>
    <div class="hero-links">${r.part === 'pt' || c.noPtDate === localISODate(now) ? `<button class="link-btn${c.noPtDate === localISODate(now) ? ' lit' : ''}" data-action="no-pt" data-testid="no-pt">${c.noPtDate === localISODate(now) ? '오늘 PT 있어요' : '오늘 PT 없어요'}</button>` : ''}<button class="link-btn${c.gymClosedDate === localISODate(now) ? ' lit' : ''}" data-action="gym-closed" data-testid="gym-closed">${c.gymClosedDate === localISODate(now) ? '헬스장 휴무 해제' : '오늘 헬스장 못 가요'}</button><button class="link-btn" data-action="why">계산 자세히</button>${r.part !== 'pt' ? '<button class="link-btn" data-action="pt">PT 기록</button>' : ''}</div>
  </section>
  ${renderDashboard(state, now)}`;
}

// 홈 카드 오른쪽 근육 지도: 부위를 한쪽 색 줄 대신 그 부위가 쓰는 근육으로 보여 준다(2026-11-02 사용자 지적).
// 코어는 근육 예산 표(PART_MUSCLES)에 없어서 따로 둔다.
function heroMap(parts) {
  const muscles = (p) => (p === 'core' ? ['core'] : p === 'full' ? FULL_PARTS.flatMap((x) => PART_MUSCLES[x]) : PART_MUSCLES[p] || []);
  const ms = [...new Set(parts.flatMap(muscles))];
  if (!ms.length) return '';
  return `<div class="hero-map" data-testid="hero-map">${bodyMap({ primary: ms }, { label: `${parts.map((p) => PART_LABEL[p]).join(', ')} 근육` })}</div>`;
}

// 오늘 이미 운동을 마친 날: 추천 대신 오늘 한 것을 보여 주고, 추가 운동은 묻는다.
function renderDoneToday(state, now) {
  const hs = todaysHistory(state, now);
  const parts = [...new Set(hs.map((h) => h.part))];
  const lines = hs.map((h) => `<li>${esc(PART_LABEL[h.part])}${h.source === 'pt' ? ' (PT)' : ''}${h.volumeUnknown ? '' : `, ${Number(h.workSets) || 0}세트`}${h.durationSec ? `, ${Math.round(h.durationSec / 60)}분` : ''}</li>`).join('');
  const x = recommendPart(state, now, { extra: true });
  const extraBtn = PART_OPTS.includes(x.part)
    ? `<button class="btn" data-action="start" data-part="${x.part}" data-extra="1" data-home="${x.home ? 1 : 0}">추가로 ${esc(REC_LABEL[x.part])} 하기</button>` : '';
  return `<section class="card hero done" data-testid="done-today">
    <div class="hero-top"><div>
      <div class="title" data-testid="rec-title">${parts.map((p, i) => nw(`${esc(PART_LABEL[p])}${i < parts.length - 1 ? ',' : ' 완료'}`)).join(' ')}</div></div>${heroMap(parts)}</div>
    <ul class="reasons">${lines}</ul>
    <div class="small" style="margin-top:10px">오늘 할 운동은 끝났습니다. 이제는 회복이 다음 운동을 만듭니다.</div>
    <div class="sep"></div>
    <h3>추가 운동을 할까요?</h3>
    <div class="small">${x.part === 'rest' ? esc(x.why) : '한다면 오늘 안 한 부위를 짧게 권합니다.'}</div>
    <div class="row" style="margin-top:10px">${extraBtn}<button class="btn ghost" data-action="start-manual" data-extra="1">다른 부위 고르기</button><button class="btn ghost" data-action="pt">PT 기록</button></div>
  </section>`;
}

// 운동 시작 전 확인 시트. 부위, 컨디션, 가능 시간, 강도는 오늘 고른 값이 없으면 비워 두고 반드시 고르게 한다.
// date: 홈 화면 컨디션 카드에서 고른 운동 날짜(다시 짜기면 세션 날짜). 오늘이 아니면 날짜 칸을 펼쳐 보여 준다.
// replan: 진행 중 세션의 '오늘 설정 바꾸기'. 같은 시트로 고른 값만 바꿔 그 자리에서 다시 짠다. why: 지금 세션에 적어 둔 이유.
export function startSheetHtml(state, { part = null, rec = null, home = false, extra = false, date = null, replan = false, why = '', now = new Date() } = {}) {
  const day = date || localISODate(now);
  const c = effectiveCheck(state, now);
  const ok = checkConfirmed(state, now);
  const chips = (k, list, cur, { required = false } = {}) => `<div class="pick" data-k="${k}"${required ? ' data-required="1"' : ''}>${list.map(([v, l, hint]) => `<button type="button" class="chip${cur !== null && String(v) === String(cur) ? ' on' : ''}" data-v="${esc(v)}" aria-pressed="${cur !== null && String(v) === String(cur)}">${esc(l)}${hint ? `<small>${esc(hint)}</small>` : ''}</button>`).join('')}</div>`;
  const val = (k) => (ok.includes(k) ? c[k] : null);
  const doneParts = extra ? new Set(todaysHistory(state, now).flatMap((h) => [h.part, ...sessionParts(state, h)])) : new Set();
  const parts = PICK_PARTS.map((p) => [p, PART_LABEL[p], p === rec ? '추천' : doneParts.has(p) ? '오늘 함' : '']);
  const last = state.history.length && (!ok.includes('minutes') || !ok.includes('intensity')) ? `<div class="tiny" style="margin-top:4px">지난번: ${c.minutes}분, ${INTENSITY[c.intensity]}</div>` : '';
  return `<div class="startform">
    <h3>${replan ? '오늘 설정 바꾸기' : extra ? '추가 운동 설정' : '오늘 운동 설정'}</h3>
    <p class="small">${replan ? '바꾼 값으로 지금 계획을 그 자리에서 다시 짭니다.' : '오늘 상태로 운동 개수와 세트 수를 정합니다.'}</p>
    <div class="pick-label">부위</div>${chips('part', parts, part, { required: true })}
    <div class="pick-label">컨디션</div>${chips('energy', ENERGY, val('energy'), { required: true })}
    <div class="pick-label">가능 시간</div>${chips('minutes', MINUTES.map((m) => [m, `${m}분`]), val('minutes'), { required: true })}
    <div class="pick-label">강도</div>${chips('intensity', [['light', '가볍게', '세트 적게, 무게 10% 낮게'], ['normal', '일반', ''], ['strength', '근력 중심', '첫 메인 운동 무겁게']], val('intensity'), { required: true })}
    ${last}
    <div class="pick-label">상체 근육통</div>${chips('upperDoms', DOMS, c.upperDoms)}
    <div class="pick-label">하체 근육통</div>${chips('lowerDoms', DOMS, c.lowerDoms)}
    <div class="pick-label">통증·불편</div>${chips('pain', Object.entries(PAIN), c.pain)}
    <div class="warnbox hidden" data-testid="start-warn"></div>
    <label class="setting"><span>집에서 (헬스장 없이)</span><input type="checkbox" name="home"${home ? ' checked' : ''}></label>
    <details class="more"${day !== localISODate(now) ? ' open' : ''}><summary>날짜, 추천과 다르게 고른 이유</summary>
      <label class="field" style="margin-top:6px">운동 날짜<input type="date" name="date" value="${esc(day)}"></label>
      <textarea name="why" autocomplete="off" placeholder="추천과 다르게 고른 이유 (선택): PT 일정, 기구, 선호 등" style="margin-top:6px">${esc(why)}</textarea>
    </details>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok" data-testid="start-go" disabled>${replan ? '다시 짜기' : '시작'}</button></div>
  </div>`;
}

function renderDashboard(state, now) {
  const recent = PART_OPTS.map((p) => { const d = daysSince(state, p, now); return `<div class="recent"><b>${PART_LABEL[p]}</b><span>${d >= 99 ? '기록 없음' : d === 0 ? '오늘' : `${d}일 전`}</span></div>`; }).join('');
  const rows = Object.keys(MUSCLE_BUDGET).map((m) => ({ m, v: muscleSets(state, m, now), b: MUSCLE_BUDGET[m] }));
  const bar = ({ m, v, b }) => `<div class="bar-row"><span>${MUSCLE_LABEL[m]}</span><div class="bar"><i style="width:${Math.min(100, (v / b) * 100)}%"></i></div><span class="tiny">${v}/${b}</span></div>`;
  const lacking = rows.filter((x) => x.v < x.b * 0.5);
  const rest = rows.filter((x) => x.v >= x.b * 0.5);
  return `<section class="card">
    <h3>최근 부위</h3><div class="recent-grid">${recent}</div>
    <div class="sep"></div><h3>이번 주 부족한 근육 <span class="tiny">${joinMeta(['최근 7일', '목표의 절반 미만'])}</span></h3>
    <div class="bars">${lacking.map(bar).join('') || '<div class="small">모든 근육이 목표의 절반 이상입니다.</div>'}</div>
    ${rest.length ? `<details class="more"><summary>나머지 ${rest.length}개 근육</summary><div class="bars" style="margin-top:6px">${rest.map(bar).join('')}</div></details>` : ''}
  </section>`;
}

// ---------- 세션 ----------

function unitOf(e) { return e.measure === 'seconds' ? '초' : '회'; }

function weightLabel(e, w) {
  if (w === null || w === undefined) return e.loadMode === 'bodyweight' ? '체중' : '<small>kg 입력</small>';
  if (e.loadMode === 'bodyweight') return `+${w}<small>kg</small>`;
  if (e.loadMode === 'assist') return `${w}<small>보조</small>`;
  if (w === 0 && EMPTY_OK.includes(e.loadMode)) return '<small>빈 기구</small>';
  return `${w}<small>kg</small>`;
}

// 코어 맨몸 운동은 무게를 더할 일이 거의 없어 버튼 없이 '체중'만 보인다(10/11 메모). 이미 +kg 을 적은 세트가 있으면 그대로 둔다.
// 스트레칭도 같다(정책 22절).
function noWeight(e) {
  return e.loadMode === 'bodyweight' && ((e.primary || []).includes('core') || isStretch(e)) && e.sets.every((z) => z.weight === null || z.weight === undefined);
}

function stepper(action, uid, i, field, label, testid) {
  return `<div class="stepper" data-testid="${testid}"><button data-action="${action}" data-uid="${uid}" data-i="${i}" data-f="${field}" data-d="-1" aria-label="줄이기">−</button><button class="val" data-action="num" data-uid="${uid}" data-i="${i}" data-f="${field}">${label}</button><button data-action="${action}" data-uid="${uid}" data-i="${i}" data-f="${field}" data-d="1" aria-label="늘리기">+</button></div>`;
}

// 다음에 할 세트: 운동 순서대로 첫 미완료 세트.
export function nextSet(session) {
  for (const e of session?.exercises || []) {
    const i = e.sets.findIndex((z) => !z.done);
    if (i >= 0) return { e, i, z: e.sets[i] };
  }
  return null;
}

function setSummary(e, z) {
  const w = z.weight === null || z.weight === undefined ? '' : z.weight === 0 && EMPTY_OK.includes(e.loadMode) ? '빈 기구 × ' : `${z.weight}kg × `;
  const reps = z.split ? `L${z.leftReps ?? '-'}/R${z.rightReps ?? '-'}` : `${z.reps ?? '-'}`;
  return `${w}${reps}${unitOf(e)}`;
}

// 다음 세트 번호 ('워밍업' 또는 워밍업을 뺀 'n세트')
const setNo = (e, z) => (z.type === 'warmup' ? '워밍업' : `${e.sets.filter((x) => x.type !== 'warmup').indexOf(z) + 1}세트`);

// 휴식 끝 알림 글 (안드로이드 앱). 알림은 HTML 이 아니라 글자 그대로 보이므로 esc 를 하지 않는다.
export function restNoticeText(session) {
  const n = nextSet(session);
  return { title: '휴식이 끝났어요', body: n ? `다음 ${n.e.name} ${setNo(n.e, n.z)}, ${setSummary(n.e, n.z)}` : '마지막 세트까지 끝났어요. 저장하고 종료하세요.' };
}

// 운동 중 알림(안드로이드 앱)의 문구. 네이티브는 이 글을 그대로 그리므로, 문구를 고칠 때 APK 를 다시 깔 필요가 없다.
// 제목은 휴식 상태(resting, over, idle)로 고르고, 본문은 단계 글이다. 휴식 중이면 본문 앞에 prefix 를 붙인다.
export const NOTICE_TEXT = {
  resting: '휴식 중', over: '휴식이 끝났어요', idle: '다음 세트', prefix: '다음 ',
  done: '세트 완료', hold: '버티기 시작', skip: '바로 시작', stop: '여기까지',
  ask: '앱에서 느낌을 골라 주세요',
  end: '마지막 세트까지 끝났어요', endBody: '앱에서 저장하고 종료하세요.', endRest: '마지막 세트까지 끝났어요. 앱에서 저장하고 종료하세요.',
};

// 운동 중 알림에 넘길 계획 (core/notice.js 의 단계에 문구를 붙인다). 알림은 글자 그대로 보이므로 esc 를 하지 않는다.
export function noticePayload(state) {
  const plan = noticePlan(state, {
    describe: (e, z, kind) => (kind === 'ask' ? `${e.name} 다음 무게는 방금 세트의 느낌으로 정합니다.` : `${e.name} ${setNo(e, z)}, ${setSummary(e, z)}`),
  });
  if (!plan) return null;
  for (const st of plan.steps) if (st.phases) st.phases = st.phases.map((p) => ({ kind: p.kind, secs: p.secs, side: p.side || null, label: phaseLabel(p) }));
  return { ...plan, texts: NOTICE_TEXT };
}

function renderSetRow(e, z, i, mainNo, isNext) {
  const warm = z.type === 'warmup';
  const no = warm ? 'W' : z.heavy === 'top' ? '톱' : z.type === 'backoff' || z.heavy === 'backoff' ? 'B' : String(mainNo);
  const u = unitOf(e);
  const repsBlock = z.split
    ? `<div class="lr">${stepper('step', e.uid, i, 'leftReps', `L ${z.leftReps ?? '-'}`, `left-${i}`)}${stepper('step', e.uid, i, 'rightReps', `R ${z.rightReps ?? '-'}`, `right-${i}`)}</div>`
    : stepper('step', e.uid, i, 'reps', `${z.reps ?? '-'}<small>${u}</small>`, `reps-${i}`);
  const w = noWeight(e) ? `<div class="bw-tag" data-testid="weight-${i}">체중</div>` : stepper('step', e.uid, i, 'weight', weightLabel(e, z.weight), `weight-${i}`);
  const toggle = e.unilateral && !warm ? `<button class="split-toggle" data-action="split" data-uid="${e.uid}" data-i="${i}" data-on="${z.split ? 0 : 1}">${z.split ? '좌우 같게' : '좌우 다르게 입력'}</button>` : '';
  const cls = `set ${z.type}${z.heavy === 'top' ? ' top' : ''}${z.done ? ' done' : ''}${isNext ? ' next' : ''}`;
  const noBtn = `<button class="no" data-action="set-menu" data-uid="${e.uid}" data-i="${i}" aria-label="세트 ${no} 메뉴">${no}${z.rir !== null && !warm ? `<small>R${z.rir}</small>` : ''}</button>`;
  const doneBtn = `<button class="done-btn" data-action="done" data-uid="${e.uid}" data-i="${i}" aria-label="세트 완료" aria-pressed="${z.done}">${z.done ? iconSvg('check', 'ico') : ''}</button>`;
  if (z.split) return `<div class="${cls}" data-set="${i}">${doneBtn}${noBtn}${w}<span></span>${repsBlock}${toggle}</div>`;
  return `<div class="${cls}" data-set="${i}">${doneBtn}${noBtn}${w}${repsBlock}${toggle}</div>`;
}

function renderExercise(state, e, idx, ui, next) {
  const mains = e.sets.filter((z) => z.type !== 'warmup');
  const allDone = mains.length > 0 && mains.every((z) => z.done);
  // 다 끝났고 느낌까지 받았으면 한 줄로 접는다 (눌러서 다시 펼침). 스트레칭은 느낌을 묻지 않아 끝나면 바로 접는다.
  const stretch = isStretch(e);
  // 접힌 줄에서 바로 메모한다. 펴고, 적고, 느낌 버튼을 두 번 눌러 다시 접던 과정을 한 번 누르기로 줄인다(2026-11-02 사용자 지적).
  if (allDone && (e.effort || stretch) && !ui.expanded?.has(e.uid)) {
    const memo = (e.memo || '').trim().split('\n')[0];
    return `<section class="card ex collapsed" data-uid="${e.uid}" data-exercise="${esc(e.exerciseId)}">
      <div class="fold-row"><button class="ex-fold" data-action="expand" data-uid="${e.uid}"><span class="ex-title"><span class="ok">${iconSvg('check', 'ico')}</span> ${idx + 1}. ${esc(e.name)}</span>
      <span class="small" data-testid="ex-summary">${joinMeta([...mains.map((z) => setSummary(e, z)), ...(e.effort ? [EFFORT_LABEL[e.effort]] : [])])}</span>${memo ? `<span class="fold-memo" data-testid="fold-memo">메모: ${esc(memo)}</span>` : ''}</button>
      <button class="btn sm ghost fold-memo-btn" data-action="memo" data-uid="${e.uid}" data-testid="fold-memo-btn">${iconSvg('memo')}${memo ? '메모 수정' : '메모'}</button></div></section>`;
  }
  const badge = stretch ? '스트레칭' : e.unilateral ? '좌우' : e.compound ? '복합' : '보조';
  const restNow = e.restToday ?? e.rest;
  // 항목 안이 아니라 항목 사이에서만 꺾는다(320 폭에서 '휴식 / 90초', '덤벨 / 1개당'으로 꺾였다). 쉼표는 앞 덩어리 끝에 붙인다.
  const restTodayOn = e.restToday !== null && e.restToday !== e.rest;
  const metaGoal = e.heavy
    ? `${nw('<b class="heavy-tag">무거운 날</b>')} ${nw(`톱세트 ${HEAVY.top[0]}~${HEAVY.top[1]}회,`)} ${nw(`백오프 ${HEAVY.backoff[0]}~${HEAVY.backoff[1]}회,`)}`
    : nw(`목표 ${e.range[0]}~${e.range[1]}${unitOf(e)},`);
  const exMeta = `${metaGoal} ${nw(`휴식 ${restNow}초${restTodayOn ? '' : ','}`)}${restTodayOn ? ` ${nw('(오늘),')}` : ''} ${nw(esc(MODE_LABEL[e.loadMode] || e.loadMode))}`;
  let mainNo = 0;
  const rows = e.sets.map((z, i) => renderSetRow(e, z, i, z.type === 'warmup' ? 0 : ++mainNo, !!next && next.e.uid === e.uid && next.i === i)).join('');
  const effort = allDone && !stretch
    ? `<div class="effort-ask">마지막 세트 어땠나요? <span class="tiny">다음 처방에 반영됩니다</span></div><div class="effort" data-testid="effort">${EFFORTS.map((k) => `<button class="${e.effort === k ? 'on' : ''}" data-action="effort" data-uid="${e.uid}" data-v="${k}">${EFFORT_LABEL[k]}</button>`).join('')}</div>`
    : '';
  const top = e.heavy ? e.sets.find((z) => z.heavy === 'top') : null;
  const topRir = top && top.done && top.rir === null
    ? `<div class="effort-ask">톱세트에서 몇 회 더 할 수 있었나요? <span class="tiny">다음 무거운 날 무게에 반영됩니다</span></div><div class="effort" data-testid="top-rir">${[[0, '0 (한계)'], [1, '1'], [2, '2'], [3, '3 이상']].map(([v, l]) => `<button data-action="top-rir" data-uid="${e.uid}" data-i="${e.sets.indexOf(top)}" data-v="${v}">${l}</button>`).join('')}</div>` : '';
  // 기록 없는 운동: 끝낸 본세트가 가벼웠는지 묻는다 (정책 17절)
  const fj = findWeightPending(e);
  const findAsk = fj >= 0
    ? `<div class="effort-ask">${e.sets[fj].weight}kg, 본세트 무게로 어땠나요? <span class="tiny">가벼우면 워밍업으로 돌리고 무게를 올립니다</span></div><div class="effort" data-testid="find-weight">${[['light', '가벼움'], ['ok', '적당'], ['heavy', '무거움']].map(([v, l]) => `<button data-action="find-feel" data-uid="${e.uid}" data-i="${fj}" data-v="${v}">${l}</button>`).join('')}</div>` : '';
  const fold = allDone && (e.effort || stretch) ? `<button class="btn sm ghost" data-action="collapse" data-uid="${e.uid}">접기</button>` : '';
  return `<section class="card ex${allDone ? ' complete' : ''}${next && next.e.uid === e.uid ? ' current' : ''}" data-uid="${e.uid}" data-exercise="${esc(e.exerciseId)}">
    <div class="ex-head">
      <button class="ex-thumb" data-action="ex-detail" data-id="${esc(e.exerciseId)}" aria-label="${esc(e.name)} 설명 보기">${thumbHtml(e.exerciseId, e.grip, e)}</button>
      <div class="ex-head-txt"><div class="ex-title">${idx + 1}. ${esc(e.name)}</div>
      <div class="ex-sub"><span class="ex-progress" data-testid="ex-progress">${mains.filter((z) => z.done).length}/${mains.length} 완료</span><span class="badge">${badge}</span></div>
      <div class="ex-meta">${exMeta}</div></div>
      <div class="row" style="flex-wrap:nowrap"><button class="btn sm ghost" data-action="ex-menu" data-uid="${e.uid}" aria-label="운동 메뉴">${iconSvg('more', 'ico')}</button></div>
    </div>
    ${gripChip(e)}
    ${holdButton(e, allDone)}
    <div class="rx">${escText(e.prescription?.note || '')}</div>
    ${e.coach ? `<div class="coach" data-testid="coach">${escText(e.coach)}</div>` : ''}
    ${guideHtml(e)}
    <div class="sets">${rows}</div>
    ${topRir}${findAsk}
    ${effort}
    ${e.memo ? `<div class="tiny" style="margin-top:6px">메모: ${esc(e.memo)}</div>` : ''}
    <div class="ex-actions">${allDone ? '' : `<button class="btn sm" data-action="complete-rest" data-uid="${e.uid}">계획대로 완료</button>`}<button class="btn sm" data-action="quick" data-uid="${e.uid}">한 줄 기록</button><button class="btn sm" data-action="memo" data-uid="${e.uid}">${e.memo ? '메모 수정' : '메모'}</button><button class="btn sm" data-action="set-count" data-uid="${e.uid}" data-d="1">세트 +1</button><button class="btn sm" data-action="set-count" data-uid="${e.uid}" data-d="-1">세트 −1</button>${fold}</div>
  </section>`;
}

// 시간형 운동: 다음 세트를 타이머로 (좌우면 한쪽씩 + 자세 바꾸는 시간).
function holdButton(e, allDone) {
  if (e.measure !== 'seconds' || allDone) return '';
  const z = e.sets.find((x) => x.type !== 'warmup' && !x.done);
  const secs = z?.reps ?? e.prescription?.reps ?? e.range[0];
  return `<button class="btn hold-btn" data-action="hold" data-uid="${e.uid}" data-testid="hold-start">타이머로 하기 (${secs}초${e.unilateral ? ' × 좌우' : ''})</button>`;
}

function emphasisRow(s) {
  const list = EMPHASIS[s.part] || [];
  if (!list.length) return '';
  return `<div class="pv-emph" data-testid="emphasis"><div class="small">오늘 더 하고 싶은 부위</div><div class="row">${list.map((x) => `<button class="chip${s.emphasis === x.id ? ' on' : ''}" data-action="emphasis" data-v="${x.id}" aria-pressed="${s.emphasis === x.id}">${esc(x.label)}</button>`).join('')}</div>${s.emphasisWhy ? `<div class="tiny" data-testid="emphasis-why">${esc(s.emphasisWhy)} 칩을 눌러 바꿀 수 있습니다.</div>` : ''}${s.emphasisNote ? `<div class="tiny" data-testid="emphasis-note">${esc(s.emphasisNote)}</div>` : ''}</div>`;
}

function keptLine(state, s, now) {
  const names = keptMains(state, s, now);
  if (!names.length) return '';
  const head = names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}개` : names.join(', ');
  return `<div class="tiny" data-testid="kept-mains">${esc(josa(head, '은', '는'))} 지난번과 같게 둡니다. 메인 운동은 같은 운동을 이어 가야 무게와 횟수를 <span class="nw">올려 갈 수 있습니다.</span></div>`;
}

// 시작 전 미리보기 (Leap 의 루틴 상세): 근육 지도, 운동 목록과 처방, 시작, 다시 추천.
function previewCard(state, s, now) {
  const prim = [...new Set(s.exercises.flatMap((e) => e.primary))];
  const sec = [...new Set(s.exercises.flatMap((e) => e.secondary))].filter((m) => !prim.includes(m));
  const items = s.exercises.map((e) => {
    const mains = e.sets.filter((z) => z.type !== 'warmup');
    const z = mains[0];
    const meta = [`${mains.length}세트 × ${z?.reps ?? e.range[0]}${unitOf(e)}`, z?.weight !== null && z?.weight !== undefined ? `${z.weight}kg` : null, e.heavy ? '무거운 날' : null].filter(Boolean);
    return `<li><span class="pv-thumb">${thumbHtml(e.exerciseId, e.grip, e)}</span><span class="pv-txt"><b>${esc(e.name)}</b><span class="small">${joinMeta(meta)}</span></span></li>`;
  }).join('');
  const total = s.exercises.reduce((a, e) => a + e.sets.filter((z) => z.type !== 'warmup').length, 0);
  return `<section class="card preview" data-testid="preview">
    <div class="pv-top"><div><h2>시작 전 확인</h2><div class="small">${joinMeta([`운동 ${s.exercises.length}개`, `예상 ${s.estimatedMinutes}분`, `본세트 ${total}개`])}</div></div><div class="pv-map">${bodyMap({ primary: prim, secondary: sec })}</div></div>
    ${emphasisRow(s)}
    <ol class="pv-list">${items}</ol>
    ${s.planNote ? `<div class="tiny" data-testid="plan-note">${escText(s.planNote)}</div>` : ''}
    ${keptLine(state, s, now)}
    <div class="pv-actions"><button class="btn" data-action="regen" data-testid="preview-regen">다시 추천</button><button class="btn primary" data-action="begin" data-testid="preview-go">시작</button></div>
    <div class="tiny" data-testid="preview-help"><span class="nw">시간이나 컨디션은</span> <span class="nw">맨 위 점 세 개 메뉴의 '오늘 설정 바꾸기'로,</span> <span class="nw">운동은</span> <span class="nw">아래 카드의 점 세 개 메뉴로 바꿉니다.</span> <span class="nw">첫 세트를 체크해도</span> <span class="nw">바로 시작됩니다.</span></div>
  </section>`;
}

// 운동 썸네일: 동작 그림 첫 장(그립별 그림 우선), 없으면 근육 지도
export function thumbHtml(exerciseId, grip, muscles) {
  const src = exerciseImages(exerciseId, grip)[0];
  return src ? `<img class="ex-img" src="${src}" alt="" loading="lazy" decoding="async">` : bodyMap(muscles);
}

const muscleNames = (xs) => xs.map((m) => MUSCLE_LABEL[m] || m).join(', ');

// 그립을 고를 수 있는 운동: 작은 그림 + 지금 그립 이름. 누르면 그립 시트(그림, 자극 부위, 잡는 법).
function gripChip(e) {
  const g = e.grip ? gripById(e.exerciseId, e.grip) : null;
  if (!g) return '';
  return `<button class="grip-chip" data-action="grip" data-uid="${e.uid}" data-testid="grip-chip"><span class="grip-thumb" aria-hidden="true">${gripArt(g, { arm: gripArm(e.exerciseId) })}</span>
    <span class="grip-txt"><b>그립: ${joinMeta(g.name.split(', '))}</b><span class="tiny">주로 ${esc(muscleNames(e.primary))}. ${nw('눌러서 그림 보기와 바꾸기')}</span></span></button>`;
}

// 그립 시트 본문. done: 이미 완료한 세트가 있으면 보기만 한다.
export function gripSheetHtml(e, grips, done) {
  const opts = grips.map((g) => {
    const cur = g.id === e.grip;
    const prim = g.primary || (cur ? e.primary : null);
    const img = exerciseImages(e.exerciseId, g.id).slice(-1)[0];
    return `<div class="grip-opt${cur ? ' on' : ''}" data-grip="${esc(g.id)}">
      ${img ? `<img class="grip-photo" src="${img}" alt="" loading="lazy">` : ''}
      ${gripArt(g, { arm: gripArm(e.exerciseId) })}
      <div class="grip-name">${esc(g.name)}${cur ? ' <span class="tag">지금</span>' : ''}</div>
      ${prim ? `<div class="tiny">주로 ${esc(muscleNames(prim))}</div>` : ''}
      <p class="small">${esc(g.emphasis)}</p>
      <ol>${g.how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
      ${cur || done ? '' : `<button class="btn primary" data-sheet-value="${esc(g.id)}">이 그립으로</button>`}
    </div>`;
  }).join('');
  return `<h3>${esc(e.name)} 그립</h3>
    <p class="small">그림은 내 눈으로 내려다본 손입니다. 점선은 내 어깨 위치. 그립마다 다룰 수 있는 무게가 달라서, 처방은 같은 그립 기록끼리 비교합니다.${done ? ' 이미 완료한 세트가 있어 이번에는 보기만 할 수 있습니다.' : ''}</p>
    <div class="grip-list">${opts}</div>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">닫기</button></div>`;
}

// 운동 설명: 하는 방법과 주의할 점이 먼저, 근육 정보와 개인 체크 포인트는 뒤에.
function guideHtml(e) {
  const g = guideFor(e.exerciseId);
  const muscles = [...e.primary.map((m) => MUSCLE_LABEL[m] || m)].join('·');
  const list = (xs, tag) => `<${tag}>${xs.map((x) => `<li>${escText(x)}</li>`).join('')}</${tag}>`;
  const gr = e.grip ? gripById(e.exerciseId, e.grip) : null;
  return `<details class="cue" data-testid="guide"><summary>운동 방법과 주의할 점</summary>
    ${gr ? `<div class="guide-h">지금 그립: ${joinMeta(gr.name.split(', '))} ${nw(`(${esc(gr.hold)})`)}</div>${list(gr.how, 'ul')}` : ''}
    ${g ? `<div class="guide-h">하는 방법</div>${list(g.how, 'ol')}<div class="guide-h">주의할 점</div>${list(g.caution, 'ul')}` : '<div class="small">직접 만든 운동이라 설명이 없습니다. 메모에 자세 포인트를 적어 두세요.</div>'}
    ${e.cue ? `<div class="guide-h">내 체크 포인트</div><div>${esc(e.cue)}</div>` : ''}
    <div class="tiny" style="margin-top:6px">${[slotLabel(e.slot), muscles ? `주로 ${muscles}` : '', e.why].filter(Boolean).map(escText).join(', ')}</div></details>`;
}

// 세션 머리: 왼쪽은 부위와 조건, 오른쪽은 시계와 버튼. 요약(예상 시간과 세트 수)은 카드 전체 폭 줄에 둔다.
// 오른쪽 버튼이 한 줄로 넓어져도(화면 유지 중) 좁은 폭에서 요약이 세 줄로 꺾이지 않게 한다(2026-11-02 실측).
export function renderSession(state, ui, now = new Date()) {
  const s = state.session;
  const total = s.exercises.reduce((a, e) => a + e.sets.filter((z) => z.type !== 'warmup').length, 0);
  const work = countWorkSets(s);
  const missing = missingCoreSlots(state);
  const next = nextSet(s);
  const today = localISODate(now);
  // 조건 줄은 항목 사이에서만 꺾는다(320과 360 폭에서 '근력 / 중심'으로 꺾였다)
  const mode = ['진행 중', s.home ? '집' : null, `${s.minutes}분`, s.recovery ? '가볍게 한 날' : INTENSITY[s.intensity] || '일반', s.date !== today ? `${s.date} 기록` : null].filter(Boolean);
  return `
  <section class="card session-top" data-testid="session-head">
    <div class="session-head">
      <div><h2>${esc(PART_LABEL[s.part])}</h2><div class="small" data-testid="session-mode">${joinMeta(mode)}</div></div>
      <div class="head-right"><div class="clock${s.timer.running ? '' : ' paused'}" id="sessionClock">${fmtClock(timerSeconds(s.timer, now.getTime()))}</div>${s.timer.running ? '' : s.ready ? '<div class="small paused-label">시작 전</div>' : '<div class="small paused-label" data-testid="timer-paused">일시정지됨, 세트를 끝내면 다시 갑니다</div>'}
        <div class="row" style="flex-wrap:nowrap;justify-content:flex-end">
          <button class="btn sm ghost" data-action="timer" aria-label="${s.timer.running ? '일시정지' : '재개'}">${iconSvg(s.timer.running ? 'pause' : 'play', 'ico')}</button>
          <button class="btn sm ghost${ui.wakeLock ? ' lit' : ''}" data-action="wakelock" data-testid="wakelock" aria-pressed="${ui.wakeLock ? 'true' : 'false'}">${ui.wakeLock ? '화면 유지 중' : '화면 유지'}</button>
          <button class="btn sm ghost" data-action="session-menu" aria-label="세션 메뉴">${iconSvg('more', 'ico')}</button>
        </div></div>
    </div>
    <div class="small session-meta" data-testid="session-meta">${joinMeta([`예상 ${s.estimatedMinutes}분`, `운동 ${s.exercises.length}개`, `본세트 ${work}/${total}`])}</div>
    <div class="progress"><i style="width:${total ? (work / total) * 100 : 0}%"></i></div>
    ${missing.length ? `<div class="warnbox">빠진 핵심 동작: ${missing.map(slotLabel).join(', ')} <button class="btn sm" data-action="repair" style="margin-left:6px">자동 보완</button></div>` : ''}
  </section>
  ${s.ready ? previewCard(state, s, now) : ''}
  ${s.exercises.map((e, i) => renderExercise(state, e, i, ui, next)).join('')}
  <section class="card">
    <h3>세션 마치기</h3>
    <div class="small">완료한 세트만 저장합니다. 추천과 다르게 한 내용도 다음 처방에 반영됩니다.</div>
    <textarea data-action="note" autocomplete="off" placeholder="오늘 전체 메모: 컨디션, 통증, 기구 문제, 추천이 이상했던 점" style="margin-top:8px">${esc(s.note || '')}</textarea>
    <div class="row" style="margin-top:10px"><button class="btn good" data-action="finish">저장하고 종료 (${work}세트)</button><button class="btn" data-action="export-json">JSON 백업</button></div>
  </section>`;
}

// 하단 고정 영역 (Leap 의 "다음 세트 기록" 버튼 + 휴식 팝업을 한 줄로). 세션이 없으면 null.
// 다음 세트가 시간형이면 버튼이 타이머를 연다. 다 끝났으면 저장 버튼.
export function renderRestbar(state, now = Date.now()) {
  const s = state.session;
  if (!s) return null;
  const rt = s.restTimer;
  const n = nextSet(s);
  let rest = '', over = false;
  if (rt) {
    const left = Math.ceil((rt.startedAt + rt.seconds * 1000 - now) / 1000);
    over = left < 0;
    const nx = n ? `다음 ${esc(n.e.name)} ${nw(esc(setSummary(n.e, n.z)))}` : '마지막 세트까지 끝났어요';
    rest = `<div class="rest-row"><div class="rest-info"><span class="lbl" data-testid="rest-next">${nx}</span><span class="t" data-testid="rest-time">${left >= 0 ? fmtClock(left) : '+' + fmtClock(-left)}</span></div><button class="btn sm" data-action="rest-adj" data-d="-15">−15</button><button class="btn sm" data-action="rest-adj" data-d="30">+30</button><button class="btn sm" data-action="rest-stop">건너뛰기</button></div>`;
  }
  let main;
  if (s.ready) main = `<button class="btn primary dock-btn" data-action="begin" data-testid="dock-begin"><b>시작</b><span>운동 ${s.exercises.length}개, 예상 ${s.estimatedMinutes}분</span></button>`;
  else if (!n) main = `<button class="btn good dock-btn" data-action="finish" data-testid="dock-finish">저장하고 종료 (${countWorkSets(s)}세트)</button>`;
  else {
    const no = setNo(n.e, n.z);
    const timed = n.e.measure === 'seconds' && n.z.type !== 'warmup';
    main = `<button class="btn primary dock-btn" data-action="${timed ? 'hold' : 'next-set'}" data-uid="${n.e.uid}" data-i="${n.i}" data-testid="dock-next"><b>${timed ? '타이머로 다음 세트' : '다음 세트 기록'}</b><span>${esc(n.e.name)} ${nw(`${no},`)} ${nw(esc(setSummary(n.e, n.z)))}</span></button>`;
  }
  return { over, html: `${rest}${main}` };
}

// ---------- 기록 ----------

export function renderRecords(state, ui, now = new Date()) {
  const hs = [...state.history].sort((a, b) => b.date.localeCompare(a.date)).slice(0, ui.historyLimit || 30);
  const items = hs.map((h) => `<div class="hist-item"><div><b>${esc(h.date)}, ${esc(PART_LABEL[h.part])}</b>${h.source === 'pt' ? ' <span class="badge">PT</span>' : ''}${h.source === 'pt' && h.emphasis ? ` <span class="badge">${esc((EMPHASIS[h.part] || []).find((x) => x.id === h.emphasis)?.label || '')} 위주</span>` : ''}${h.light ? ' <span class="badge">가볍게</span>' : ''}
      <div class="tiny">${[h.volumeUnknown ? '' : `${Number(h.workSets) || 0}세트`, h.durationSec ? `${Math.round(h.durationSec / 60)}분` : '', h.note ? esc(h.note) : ''].filter(Boolean).join(', ')}</div></div>
      <button class="btn sm ghost" data-action="hist-edit" data-id="${esc(h.id)}">수정</button></div>`).join('') || '<div class="small">기록 없음</div>';
  const weeks = {};
  const cutoff = now.getTime() - 28 * 86400000;
  for (const h of state.history) {
    const d = parseDateLocal(h.date);
    if (!d || d.getTime() < cutoff || d.getTime() > now.getTime() + 86400000) continue;
    const m = new Date(d); m.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const k = localISODate(m);
    weeks[k] ??= { push: 0, pull: 0, lower: 0, core: 0, sessions: 0 };
    // 전신 세션은 운동 기록의 부위대로 나눠 센다(정책 25절). 세트 수를 모르는 PT 는 지금처럼 0 으로 둔다.
    for (const p of PART_OPTS) weeks[k][p] += h.part === 'full' ? partSetsOf(state, h, p) : h.part === p ? Number(h.workSets) || 0 : 0;
    weeks[k].sessions++;
  }
  const weekHtml = Object.keys(weeks).sort().reverse().map((k) => { const w = weeks[k]; return `<div class="source"><b>${k} 주</b><div class="small">${joinMeta([`세션 ${w.sessions}회`, `Push ${w.push}`, `Pull ${w.pull}`, `Lower ${w.lower}`, `Core ${w.core}세트`])}</div></div>`; }).join('') || '<div class="small">최근 4주 기록 없음</div>';
  const backupDays = state.lastBackup ? Math.floor((now.getTime() - new Date(state.lastBackup).getTime()) / 86400000) : null;
  return `${renderReport(state, ui, now)}
  <section class="card"><h3>최근 세션</h3>${items}
    ${state.history.length > hs.length ? '<button class="btn sm" data-action="more-history" style="margin-top:8px">더 보기</button>' : ''}</section>
  <section class="card"><h3>주간 요약</h3>${weekHtml}</section>
  <section class="card"><h3>백업과 내보내기</h3>
    <div class="small">${backupDays === null ? '아직 파일 백업이 없습니다.' : `마지막 백업 ${backupDays}일 전.`} 폰을 바꾸거나 주소를 옮길 때 JSON 백업으로 옮깁니다.</div>
    <div class="row" style="margin-top:10px"><button class="btn" data-action="export-json">JSON</button><button class="btn" data-action="export-csv">CSV</button><button class="btn" data-action="export-txt">TXT</button><button class="btn" data-action="print">인쇄/PDF</button><button class="btn primary" data-action="import">복원</button></div>
    <input type="file" id="importFile" accept=".json,application/json" class="hidden">
  </section>`;
}

// ---------- 설정 ----------

const GOAL_HINT = { hypertrophy: '보통 8~12회로, 지금까지의 기본값입니다', strength: '복합 운동을 5~8회로 무겁게 하고 휴식은 길게 둡니다', endurance: '12~15회로 가볍게 하고 휴식은 짧게 둡니다' };

export function renderSettings(state, ui) {
  const st = state.settings;
  const goal = st.goal || 'hypertrophy';
  const goalCard = `<section class="card"><h3>목표</h3><div class="small">운동마다 목표 횟수 범위가 바뀝니다. 운동별로 직접 정한 범위가 있으면 그것이 우선입니다.</div>
    <div class="goal-list">${Object.entries(GOALS).map(([k, l]) => `<button class="goal-opt${goal === k ? ' on' : ''}" data-action="goal" data-v="${k}" aria-pressed="${goal === k}"><b>${l}</b><span class="small">${escText(GOAL_HINT[k])}</span>${goal === k ? `<span class="goal-check">${iconSvg('check', 'ico')}</span>` : ''}</button>`).join('')}</div></section>`;
  const days = [['none', '고정 없음'], [1, '월'], [2, '화'], [3, '수'], [4, '목'], [5, '금'], [6, '토']];
  const equip = Object.entries(EQUIPMENT).filter(([k]) => k !== 'none').map(([k, n]) => `<label class="setting"><span>${esc(n)}</span><input type="checkbox" data-action="equip" data-k="${k}"${hasEquipment(st.equipment, k) ? ' checked' : ''}></label>`).join('');
  const unav = (st.unavailableExercises || []).map((id) => `<div class="setting"><span>${esc(catalogById(id)?.name || state.customExercises.find((c) => c.id === id)?.name || id)}</span><button class="btn sm" data-action="unavail-remove" data-id="${esc(id)}">다시 사용</button></div>`).join('') || '<div class="small">없음</div>';
  const all = [...ALL_CATALOG, ...state.customExercises];
  const prefIds = Object.keys(state.prefs || {});
  const prefs = prefIds.map((id) => { const x = all.find((y) => y.id === id); const p = state.prefs[id]; return `<div class="setting"><span>${esc(x?.name || id)}<span class="tiny" style="display:block">${joinMeta([p.loadMode && MODE_LABEL[p.loadMode], p.increment !== undefined && `증량 ${p.increment}`, p.rest && `휴식 ${p.rest}초`, p.range && `${p.range[0]}~${p.range[1]}회`, p.since && `${p.since}부터 다시 잼`].filter(Boolean))}</span></span><button class="btn sm nw" data-action="pref-edit" data-id="${esc(id)}">수정</button></div>`; }).join('') || '<div class="small">기본값 그대로 사용 중</div>';
  const storage = ui.storage || {};
  const bad = '<b style="color:var(--bad)">오류</b>';
  return `${goalCard}
  <section class="card"><h3>일정과 개인 정책</h3>
    <div class="grid2">
      <label class="field">일요일 헬스장 휴무<select data-action="setting" data-k="gymClosedSunday">${opt('true', '예', String(st.gymClosedSunday))}${opt('false', '아니오', String(st.gymClosedSunday))}</select></label>
      <label class="field">PT 요일 (보통)<select data-action="setting" data-k="ptDay">${days.map(([v, l]) => opt(v, l, st.ptDay ?? 'none')).join('')}</select></label>
    </div>
    <label class="setting"><span>허리 부하 큰 힙힌지 자동 추천 제외</span><input type="checkbox" data-action="setting-bool" data-k="avoidHinge"${st.avoidHinge !== false ? ' checked' : ''}></label>
    <label class="setting"><span>편측 하체는 왼쪽 먼저 하고, 오른쪽이 왼쪽 반복을 넘지 않게 안내</span><input type="checkbox" data-action="setting-bool" data-k="leftFirst"${st.leftFirst !== false ? ' checked' : ''}></label>
  </section>
  <section class="card"><h3>헬스장에 없는 운동</h3>${unav}</section>
  <section class="card"><h3>운동별 설정</h3><div class="small">중량 방식, 증량 단위, 기본 휴식, 반복 범위를 바꾼 운동만 보입니다.</div>${prefs}
    <button class="btn sm" data-action="pref-pick" style="margin-top:8px">운동 골라서 설정</button></section>
  <section class="card"><h3>집에 있는 장비</h3><div class="small">헬스장 휴무일과 일요일 홈 운동에서 쓸 수 있는 장비입니다. 없으면 맨몸 운동만 추천합니다.</div>${['dumbbell', 'dumbbell_bench', 'pullup'].map((k) => `<label class="setting"><span>${esc(EQUIPMENT[k])}</span><input type="checkbox" data-action="home-equip" data-k="${k}"${(st.homeEquipment || []).includes(k) ? ' checked' : ''}></label>`).join('')}</section>
  <section class="card"><h3>헬스장 장비</h3>${equip}</section>
  <section class="card"><h3>저장 상태</h3>
    <div class="small" data-testid="storage-status">${nw(`기기 저장: ${storage.local === 'error' ? bad : '정상'},`)} ${nw(`백업 저장소: ${storage.idb === 'error' ? bad : storage.idb === 'ok' ? '정상' : '확인 중'},`)} ${nw(`영구 저장: ${storage.persisted === true ? '허용됨' : storage.persisted === false ? '미허용' : '확인 중'}`)}${storage.persisted === false ? ' (홈 화면에 설치하면 허용되기 쉽습니다)' : ''}</div>
    <div class="tiny" style="margin-top:4px">저장 번호 ${state.revision}, ${state.savedAt ? new Date(state.savedAt).toLocaleString('ko-KR') : '-'}</div>
  </section>
  ${syncCard(ui.sync)}
  ${noticeCard(ui.notice)}
  <section class="card"><h3>추천 근거</h3><button class="btn" data-action="evidence">근거와 앱 정책 보기</button></section>
  <section class="card"><h3>앱 정보</h3><div class="small" data-testid="app-version">버전 ${esc(ui.version || '확인 중')}</div><div class="tiny">${ui.sync ? '데이터는 이 기기와 GitHub 저장소에 저장됩니다.' : '데이터는 이 기기에만 저장됩니다.'}</div>
    <button class="btn sm" data-action="check-update" style="margin-top:8px">업데이트 확인</button>
    <div class="tiny credit" data-testid="media-credit" style="margin-top:10px">운동 그림: <a href="${MEDIA_CREDIT.url}" target="_blank" rel="noopener">${esc(MEDIA_CREDIT.text)}</a></div></section>`;
}

// 안드로이드 앱에서만 보이는 휴식 끝 알림 상태 (ui/native.js 의 notice)
function noticeCard(nt) {
  if (!nt?.available) return '';
  const on = nt.display === 'granted';
  const exactOff = on && nt.exact && nt.exact !== 'granted';
  const line = nt.error ? `알림을 준비하지 못했습니다. ${esc(nt.error)}`
    : nt.display === null ? '알림 권한을 확인하는 중입니다.'
    : !on ? '알림이 꺼져 있어 휴식이 끝나도 알리지 못합니다. 휴대전화 설정의 앱 알림에서 Workout Coach 알림을 켜 주세요.'
    : exactOff ? '알림은 켜져 있지만 정확한 시각 알람이 꺼져 있어 늦게 울릴 수 있습니다.'
    : nt.workout && nt.alarm ? `운동하는 동안 알림 창과 잠금 화면에 남은 휴식과 ${nw('다음 세트가')} 보이고, 알림의 세트 완료 버튼으로 앱을 ${nw('열지 않고')} 기록합니다. 휴식이 끝나면 ${nw('무음 모드에서도')} 이어폰으로 소리를 냅니다. ${nw('이어폰이 없으면')} 스피커로 내고, 크기는 ${nw('미디어 볼륨을')} 따릅니다.`
    : nt.workout ? '운동하는 동안 알림 창과 잠금 화면에 남은 휴식과 다음 세트가 보이고, 알림의 세트 완료 버튼으로 앱을 열지 않고 기록합니다. 휴식이 끝나면 진동과 소리로 알립니다.'
    : '휴식이 끝나면 화면 위 알림과 진동, 소리로 알립니다. 화면이 꺼져 있어도 울립니다.';
  return `<section class="card"><h3>휴식 끝 알림</h3><div class="small" data-testid="notice-status">${line}</div>
    ${on || exactOff ? `<div class="row" style="margin-top:8px">${on ? '<button class="btn sm" data-action="notice-test">시험 알림 (10초 뒤)</button>' : ''}${exactOff ? '<button class="btn sm" data-action="notice-exact">정확한 알람 허용</button>' : ''}</div>` : ''}</section>`;
}

function syncCard(sy) {
  if (!sy) {
    return `<section class="card"><h3>기록 동기화</h3><div class="small">GitHub 비공개 저장소에 기록을 자동으로 <span class="nw">올려 둡니다.</span> 폰을 바꿔도 그대로 받고, PC에서 기록을 확인하거나 <span class="nw">고칠 수 있습니다.</span></div>
    <button class="btn sm primary" data-action="sync-connect" style="margin-top:8px">GitHub 연결</button></section>`;
  }
  const at = sy.at ? new Date(sy.at).toLocaleString('ko-KR') : '아직 없음';
  return `<section class="card"><h3>기록 동기화</h3>
    <div class="small" data-testid="sync-status">${esc(sy.repo)}, ${sy.busy ? '동기화 중...' : sy.at ? `마지막 동기화 ${esc(at)}` : nw('마지막 동기화 아직 없음')}</div>
    ${sy.error ? `<div class="warnbox">${esc(sy.error)}</div>` : ''}
    <div class="row" style="margin-top:8px"><button class="btn sm" data-action="sync-now">지금 동기화</button><button class="btn sm" data-action="sync-transfer">다른 기기 연결 (QR)</button><button class="btn sm" data-action="sync-connect">다시 연결</button><button class="btn sm" data-action="sync-disconnect">연결 끊기</button></div></section>`;
}

export function evidenceHtml() {
  return `<h3>추천 근거와 앱 정책</h3><div class="warnbox" style="margin-top:0">${esc(POLICY_NOTE)}</div>` +
    EVIDENCE.map((s) => `<div class="source"><b>${esc(s.label)}</b><div class="small">${esc(s.text)}</div><div class="tiny">${esc(s.source)}</div><a href="${esc(s.url)}" target="_blank" rel="noopener">출처 열기</a></div>`).join('') +
    '<div class="actions"><button class="btn" data-sheet-value="__cancel">닫기</button></div>';
}

export { MODE_LABEL };
