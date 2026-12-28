// 앱 진입점: 저장소 연결, 화면 렌더, 이벤트 위임.
import { createStore } from './core/store.js';
import { setReps } from './core/schema.js';
import * as T from './core/session.js';
import { applyQuickLine } from './core/quick.js';
import { toCSV, toTXT } from './core/export.js';
import { loadSyncConfig, saveSyncConfig, syncOnce, fetchRemote, validRepo, transferLink, parseTransfer } from './core/sync.js';
import { replacementCandidates, recommendPart, todaysHistory } from './core/plan.js';
import { profileFor, lastPerformance, lighterThanUsual, recoverySuggested, RECOVERY } from './core/coach.js';
import { PART_LABEL, LOAD_MODES, CORE_SLOTS, OPTIONAL_SLOTS, PART_MUSCLES, FULL_PARTS, ALL_CATALOG, MUSCLE_LABEL, EMPHASIS, slotName } from './core/catalog.js';
import { localISODate, fmtClock } from './core/util.js';
import { esc, nw, joinMeta, toast, sheet, confirmSheet, choiceSheet, listHtml, numberSheet, textSheet, handleSheetBack, sheetOpen } from './ui/dom.js';
import { renderToday, renderRecords, renderSettings, renderRestbar, restNoticeText, noticePayload, evidenceHtml, startSheetHtml, gripSheetHtml, INTENSITY, MODE_LABEL, EMPTY_OK } from './ui/views.js';
import { notice, initNotices, refreshNotices, syncRestAlarm, restAlarmOn, testNotice, openExactAlarmSetting, initWorkoutNotice, syncWorkoutNotice, workoutEvents, initBackButton } from './ui/native.js';
import { applyNoticeEvents } from './core/notice.js';
import { holdSeconds } from './core/hold.js';
import { gripsFor, gripById } from './core/grips.js';
import { runHold } from './ui/hold.js';
import { bindSwipeDelete } from './ui/swipe.js';
import { renderLibrary, exerciseDetailHtml, addExercisesHtml, bindAddSheet } from './ui/library.js';

// ---------- 저장소 어댑터 ----------
const local = { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => localStorage.setItem(k, v) };
const IDB_NAME = 'WorkoutCoachV10';
function idbOpen() {
  return new Promise((res, rej) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
let idbTimer = null, idbLatest = null;
const idb = {
  get: async () => { const db = await idbOpen(); return new Promise((res) => { const g = db.transaction('kv').objectStore('kv').get('state'); g.onsuccess = () => res(g.result || null); g.onerror = () => res(null); }); },
  // 입력이 몰릴 때를 대비해 마지막 스냅샷만 400ms 뒤에 쓴다.
  set: (snap) => new Promise((res, rej) => {
    idbLatest = snap;
    clearTimeout(idbTimer);
    idbTimer = setTimeout(async () => {
      try { const db = await idbOpen(); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(idbLatest, 'state'); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); } catch (e) { rej(e); }
    }, 400);
  }),
};

const ui = { tab: 'today', newDate: null, historyLimit: 30, wakeLock: false, storage: {}, condOpen: false, expanded: new Set(), version: null, notice };
let wakeLockHandle = null;
// 저장소에서 기록을 읽은 뒤인지. 읽기 전의 빈 상태로 운동 중 알림을 맞추면 네이티브 기록장의 버튼 기록이 지워진다.
let loaded = false;

const store = createStore({
  local, idb,
  onChange: (_s, info = {}) => { if (info.loaded) loaded = true; ui.storage = { ...ui.storage, ...store.status }; if ('persisted' in info) renderStatus(); else { render(); if (!info.loaded) scheduleSync(); } },
});
window.__store = store; // E2E 테스트용 조회 핸들
window.__native = { notice, testNotice }; // 폰에서 알림 지연을 재는 scripts/measure-notice.mjs 용

// ---------- 렌더 ----------
function render() {
  const view = document.getElementById('view');
  const now = new Date();
  ui.sync = syncView();
  if (ui.tab === 'today') view.innerHTML = renderToday(store.state, ui, now);
  else if (ui.tab === 'records') view.innerHTML = renderRecords(store.state, ui, now);
  else if (ui.tab === 'library') view.innerHTML = renderLibrary(store.state, ui);
  else view.innerHTML = renderSettings(store.state, ui);
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  renderRest();
  renderStatus();
  const f = document.getElementById('importFile');
  if (f) f.onchange = onImportFile;
}

function renderStatus() {
  const el = document.getElementById('status');
  const st = store.status;
  const bad = st.local === 'error' || st.idb === 'error';
  // 파일 백업과 GitHub 동기화 중 최근 것을 백업 시점으로 본다.
  const syncAt = syncCfg()?.at;
  const safeAt = Math.max(store.state.lastBackup ? new Date(store.state.lastBackup).getTime() : 0, syncAt ? new Date(syncAt).getTime() : 0);
  const days = safeAt ? Math.floor((Date.now() - safeAt) / 86400000) : null;
  el.innerHTML = `${bad ? '<span class="badge bad">저장 오류</span>' : ''}${sync.error ? '<span class="badge bad">동기화 실패</span>' : ''}${days === null || days >= 7 ? `<span class="badge warn">${days === null ? '백업 없음' : `백업 ${days}일 전`}</span>` : ''}${store.state.session ? '<span class="badge good">운동 중</span>' : ''}${ui.updateReady ? '<button class="badge warn" data-action="apply-update">업데이트</button>' : ''}`;
}

let restNotified = null;
function renderRest() {
  // 안드로이드 앱이면 휴식 끝 알림 예약을 지금 restTimer 에 맞춘다 (탭과 상관없이, 바뀐 때만 네이티브를 부른다)
  const ses = store.state.session;
  syncRestAlarm(ses?.restTimer || null, ses?.restTimer ? restNoticeText(ses) : null);
  syncWorkout();
  const bar = document.getElementById('restbar');
  const r = ui.tab === 'today' ? renderRestbar(store.state) : null;
  if (!r) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
  bar.classList.remove('hidden');
  bar.classList.toggle('over', r.over);
  bar.innerHTML = r.html;
  const rt = store.state.session.restTimer;
  const key = rt && `${rt.uid}:${rt.setIndex}:${rt.startedAt}`;
  // 앱의 휴식 끝 알림이 진동과 소리를 내므로, 알림을 쓸 수 있으면 화면 안 진동은 겹쳐 내지 않는다
  if (r.over && rt && restNotified !== key) { restNotified = key; if (!restAlarmOn()) navigator.vibrate?.([150, 80, 150]); }
}

// 운동 중 알림(안드로이드 앱)에 넘길 계획. 세션(커밋마다 새 객체)이나 버티기 시작 쪽 설정이 바뀐 때만 다시 계산해 넘긴다
// (renderRest 는 0.5초마다 돈다). 처음 값은 어떤 세션과도 다른 빈 객체라 첫 호출에서 한 번은 꼭 넘긴다.
let noticeFor = {}, noticeLeft;
function syncWorkout() {
  if (!notice.workout || !loaded) return;
  const ses = store.state.session, left = store.state.settings.leftFirst;
  if (ses === noticeFor && left === noticeLeft) return;
  noticeFor = ses; noticeLeft = left;
  syncWorkoutNotice(noticePayload(store.state));
}

// 폰이 잠긴 동안 알림 버튼으로 기록한 세트를 누른 시각 그대로 전이 함수에 넣는다 (core/notice.js).
// 앱 시작, 화면 복귀, 앱이 떠 있을 때의 버튼마다 부른다. 도는 중에 또 불리면 끝난 뒤 한 번 더 읽는다.
let draining = null, drainAgain = false;
function drainNotice() {
  if (!notice.workout || !loaded) return Promise.resolve();
  if (draining) { drainAgain = true; return draining; }
  draining = (async () => {
    do {
      drainAgain = false;
      const events = await workoutEvents().catch(() => []);
      if (!events.length) continue;
      // 세션이 이미 끝났으면 넣을 곳이 없다. 네이티브 기록장을 비운다.
      if (!store.state.session) { syncWorkoutNotice(null, { force: true }); continue; }
      const r = run((s) => applyNoticeEvents(s, events));
      if (r?.missing) toast(`알림에서 기록한 ${r.missing}세트는 그사이 운동이 바뀌어 넣지 못했습니다.`, 4000);
    } while (drainAgain);
  })().finally(() => { draining = null; });
  return draining;
}

// 세션 시계와 휴식 줄은 0.5초마다 다시 그린다. 휴식 중에는 남은 초가 바뀌는 순간에도 맞춰 그린다.
// 0.5초 간격만 두면 숫자가 최대 0.5초 늦게 넘어가, 알림의 시계와 1.5초쯤 벌어졌다(11/23 세션 메모, known-issues 57).
function tick() {
  let wait = 500;
  const ses = store.state.session;
  if (ses) {
    const c = document.getElementById('sessionClock');
    if (c) c.textContent = fmtClock(T.timerSeconds(ses.timer));
    renderRest();
    const rt = ses.restTimer;
    if (rt) {
      const ms = (rt.startedAt + rt.seconds * 1000 - Date.now()) % 1000;
      wait = Math.min(500, (ms > 0 ? ms : ms + 1000) + 5);
    }
  }
  setTimeout(tick, wait);
}
setTimeout(tick, 500);

// 전이 실행: 실패하면 상태 불변 + 안내.
function run(fn, okMsg) {
  try { const r = store.commit(fn); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); return r; }
  catch (e) { toast(e.message || '처리하지 못했습니다.'); return undefined; }
}

const entry = (uid) => store.state.session?.exercises.find((e) => e.uid === uid);

// ---------- 동작 ----------
const actions = {
  'apply-update': () => location.reload(),
  tab: (d) => { ui.tab = d.tab; render(); window.scrollTo(0, 0); },
  energy: (d) => run((s) => T.setCheck(s, { energy: d.v })),
  start: (d) => startFlow({ part: d.part, home: d.home === '1', extra: d.extra === '1' }),
  'no-pt': () => run((s) => { const t = localISODate(); s.check.noPtDate = s.check.noPtDate === t ? null : t; }),
  'gym-closed': () => run((s) => { const t = localISODate(); s.check.gymClosedDate = s.check.gymClosedDate === t ? null : t; }),
  'complete-rest': (d) => run((s) => T.completeRemaining(s, d.uid), (n) => (n ? `${n}세트를 계획대로 완료했습니다. 다르게 한 세트만 고치세요.` : '완료할 세트가 없습니다.')),
  'start-manual': (d) => {
    const homeDefault = store.state.check.gymClosedDate === localISODate() || (new Date().getDay() === 0 && store.state.settings.gymClosedSunday);
    startFlow({ part: null, home: homeDefault, extra: d.extra === '1' });
  },
  pt: () => logPT(),
  evidence: () => sheet(evidenceHtml()),
  timer: () => run((s) => T.toggleSessionTimer(s)),
  wakelock: () => toggleWakeLock(),
  repair: () => run((s) => T.repairSession(s), (n) => (n ? `핵심 동작 ${n}개를 채웠습니다.` : '채울 수 있는 운동이 없습니다.')),
  'add-ex': () => addExercise(),
  grip: (d) => pickGrip(d.uid),
  hold: (d) => holdSet(d.uid),
  begin: () => { run((s) => T.beginSession(s)); window.scrollTo(0, 0); },
  emphasis: (d) => run((s) => T.setEmphasis(s, d.v)),
  regen: () => run((s) => T.regenerateSession(s), (n) => (n ? `운동 ${n}개를 다른 것으로 바꿨습니다.` : '대신할 운동이 없어 그대로입니다.')),
  goal: (d) => run((s) => { s.settings.goal = d.v; }, '목표를 바꿨습니다. 다음 세션부터 반영됩니다.'),
  'lib-group': (d) => { ui.libGroup = d.g; render(); },
  'ex-detail': (d) => openExerciseDetail(d.id),
  discard: async () => {
    if (T.sessionHasUserData(store.state) && !(await confirmSheet('입력한 기록까지 모두 버릴까요? 되돌릴 수 없습니다.', { ok: '버리기', danger: true }))) return;
    run((s) => T.discardSession(s), '세션을 버렸습니다.');
  },
  step: (d) => stepValue(d),
  num: async (d) => {
    const e = entry(d.uid); const z = e?.sets[+d.i];
    if (!z) return;
    const title = d.f === 'weight' ? `${e.name} 중량 (kg)` : `${e.name} ${d.f === 'leftReps' ? '왼쪽 ' : d.f === 'rightReps' ? '오른쪽 ' : ''}${e.measure === 'seconds' ? '시간(초)' : '반복'}`;
    const zeroLabel = d.f === 'weight' && e.loadMode === 'plates' ? '양쪽에 꽂은 원판을 더한 무게입니다. 예: 한쪽 20 + 20 = 40. 원판이 없으면 0 (빈 기구).' : d.f === 'weight' && EMPTY_OK.includes(e.loadMode) ? '원판을 하나도 안 꽂았으면 0 을 입력하세요 (빈 기구).' : d.f === 'weight' && e.loadMode === 'assist' ? '보조중량: 몸무게를 덜어 주는 무게입니다. 숫자가 클수록 쉽습니다.' : '';
    const combos = d.f === 'weight' && !z.split ? recentCombos(e) : [];
    const v = await numberSheet(title, z[d.f], { step: d.f === 'weight' ? 'any' : '1', zeroLabel, recent: d.f === 'weight' ? recentWeights(e) : [], combos });
    if (v === undefined) return;
    // 횟수를 먼저: 무게를 넣으면 워밍업 행이 생겨 인덱스가 밀린다
    if (v && typeof v === 'object') return run((s) => { T.editSet(s, d.uid, +d.i, 'reps', v.reps); T.editSet(s, d.uid, +d.i, 'weight', v.weight); });
    run((s) => T.editSet(s, d.uid, +d.i, d.f, v));
  },
  // 하단 "다음 세트 기록": 처방값 그대로 그 세트를 완료한다 (✓ 과 같은 전이)
  'next-set': (d) => actions.done(d),
  done: (d) => {
    const wasDone = entry(d.uid)?.sets[+d.i]?.done;
    run((s) => T.toggleSetDone(s, d.uid, +d.i));
    if (!wasDone) scrollToNext();
  },
  split: (d) => run((s) => T.setSplit(s, d.uid, +d.i, d.on === '1')),
  effort: (d) => {
    ui.expanded.delete(d.uid);
    run((s) => T.setEffort(s, d.uid, entry(d.uid)?.effort === d.v ? null : d.v));
    scrollToNext();
  },
  expand: (d) => { ui.expanded.add(d.uid); render(); },
  collapse: (d) => { ui.expanded.delete(d.uid); render(); },
  'toggle-cond': () => { ui.condOpen = !ui.condOpen; render(); },
  why: () => {
    const r = recommendPart(store.state);
    sheet(`<h3>추천 계산 자세히</h3><div class="small">${esc(r.why)} (신뢰도 ${esc(r.confidence || '-')})</div><ul class="reasons">${(r.detail || []).map((x) => `<li>${x.includes(', ') ? joinMeta(x.split(', ')) : esc(x)}</li>`).join('')}</ul><div class="actions"><button class="btn" data-action="evidence-open" data-sheet-value="evidence">추천 근거</button><button class="btn primary" data-sheet-value="__cancel">닫기</button></div>`).then((v) => { if (v === 'evidence') sheet(evidenceHtml()); });
  },
  'session-menu': () => sessionMenu(),
  'check-update': () => checkUpdate(),
  quick: (d) => quickLine(d.uid),
  memo: (d) => editMemo(d.uid),
  'set-menu': async (d) => {
    const e = entry(d.uid); const z = e?.sets[+d.i];
    if (!z) return;
    const v = await choiceSheet(`${e.name} ${+d.i + 1}번째 줄`, [
      { value: 'warmup', label: '워밍업으로', hint: '볼륨에 넣지 않습니다', disabled: z.type === 'warmup' },
      { value: 'main', label: '본세트로', disabled: z.type === 'main' },
      { value: 'backoff', label: '백오프로', hint: '톱세트 뒤 가벼운 추가 세트', disabled: z.type === 'backoff' },
      { value: 'rir', group: 'rir', label: `이 세트 RIR 직접 입력${z.rir !== null ? ` (지금 ${z.rir})` : ''}`, hint: '선택 사항. 보통은 운동 끝에 느낌 버튼으로 충분합니다' },
    ]);
    if (!v) return;
    if (v === 'rir') { const n = await numberSheet('남은 반복 (RIR)', z.rir, { step: '1' }); if (n !== undefined) run((s) => T.editSet(s, d.uid, +d.i, 'rir', n)); return; }
    run((s) => T.editSet(s, d.uid, +d.i, 'type', v));
  },
  'find-feel': (d) => run((s) => T.setFindFeel(s, d.uid, +d.i, d.v)),
  'top-rir': (d) => run((s) => T.editSet(s, d.uid, +d.i, 'rir', +d.v)),
  'set-count': (d) => run((s) => T.changeSetCount(s, d.uid, +d.d)),
  'ex-menu': (d) => exerciseMenu(d.uid),
  'rest-adj': (d) => { const rt = store.state.session?.restTimer; if (rt) run((s) => T.adjustRest(s, rt.uid, +d.d)); },
  'rest-stop': () => run((s) => T.stopRest(s)),
  'notice-test': async () => { toast((await testNotice(10)) ? `10초 뒤에 시험 알림이 옵니다. 화면을 꺼 두고${notice.alarm ? ` ${tightName('무음 모드로')} 바꿔` : ''} 기다려 보세요.` : '알림 권한이 없어 시험 알림을 보낼 수 없습니다.', 4000); },
  'notice-exact': async () => { await openExactAlarmSetting(); render(); },
  finish: () => finishSession(),
  'export-json': () => exportJSON(),
  'sync-connect': () => connectSync(),
  'sync-now': () => runSync({ manual: true }),
  'sync-transfer': () => showTransferQR(),
  'sync-disconnect': async () => { if (await confirmSheet('GitHub 동기화 연결을 끊을까요? 이 폰과 저장소의 기록은 그대로 남습니다.', { ok: '연결 끊기' })) { saveSyncConfig(local, null); sync.error = null; render(); toast('연결을 끊었습니다.'); } },
  'export-csv': () => download(`workout_coach_${localISODate()}.csv`, toCSV(store.state), 'text/csv;charset=utf-8'),
  'export-txt': () => download(`workout_coach_${localISODate()}.txt`, toTXT(store.state), 'text/plain;charset=utf-8'),
  print: () => window.print(),
  import: () => document.getElementById('importFile')?.click(),
  'more-history': () => { ui.historyLimit += 30; render(); },
  'hist-edit': (d) => editHistory(d.id),
  'unavail-remove': (d) => run((s) => { s.settings.unavailableExercises = s.settings.unavailableExercises.filter((x) => x !== d.id); }),
  'pref-edit': (d) => editPref(d.id),
  'pref-pick': async () => {
    const all = [...ALL_CATALOG, ...store.state.customExercises];
    const id = await choiceSheet('설정할 운동', all.map((x) => ({ value: x.id, label: x.name, hint: PART_LABEL[x.part] })));
    if (id) editPref(id);
  },
};

// change/input 이벤트용
const changeActions = {
  'report-ex': (d, el) => { ui.reportEx = el.value; render(); },
  check: (d, el) => { if (el.value !== '') run((s) => T.setCheck(s, { [d.k]: el.value })); },
  'new-date': (d, el) => { ui.newDate = el.value || null; },
  'session-date': (d, el) => run((s) => T.setSessionDate(s, el.value), '운동 날짜를 바꿨습니다.'),
  setting: (d, el) => run((s) => { s.settings[d.k] = d.k === 'ptDay' ? (el.value === 'none' ? null : +el.value) : el.value === 'true'; }),
  'setting-bool': (d, el) => run((s) => { s.settings[d.k] = el.checked; }),
  equip: (d, el) => run((s) => { s.settings.equipment[d.k] = el.checked; }),
  'home-equip': (d, el) => run((s) => { const xs = new Set(s.settings.homeEquipment || []); if (el.checked) xs.add(d.k); else xs.delete(d.k); s.settings.homeEquipment = [...xs]; }),
};
// 타이핑 중 다시 그리면 포커스를 잃으므로 조용히 저장만 한다.
const inputActions = {
  // 검색은 다시 그리지 않고 목록만 거른다 (다시 그리면 입력 중 포커스를 잃는다)
  'lib-q': (d, el) => {
    ui.libQuery = el.value;
    const q = el.value.trim().toLowerCase();
    document.querySelectorAll('.lib-item').forEach((x) => x.classList.toggle('hidden', !!q && !x.dataset.search.includes(q)));
  },
  note: (d, el) => { try { store.commit((s) => T.setSessionNote(s, el.value), { silent: true }); } catch { /* 세션 없음 */ } },
};

document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-action]');
  if (!b || b.closest('#sheet')) return;
  if (b.tagName === 'SELECT' || b.tagName === 'INPUT' || b.tagName === 'TEXTAREA') return;
  const fn = actions[b.dataset.action];
  if (fn) { ev.preventDefault(); fn({ ...b.dataset }); }
});
// 세트 줄을 왼쪽으로 밀면 지운다. 실패(마지막 세트)하면 밀린 줄을 제자리로 다시 그린다.
bindSwipeDelete(document, (uid, i) => {
  const name = entry(uid)?.name || '';
  const r = run((s) => T.deleteSet(s, uid, i));
  if (!r) { render(); return; }
  toast(`${name} ${i + 1}번째 줄을 지웠습니다.`, 5000, { label: '되돌리기', run: () => run((s) => T.restoreSet(s, r)) });
});
document.getElementById('tabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tab]'); if (b) actions.tab({ tab: b.dataset.tab }); });
document.addEventListener('change', (ev) => { const el = ev.target.closest('[data-action]'); const fn = el && changeActions[el.dataset.action]; if (fn) fn({ ...el.dataset }, el); });
document.addEventListener('input', (ev) => { const el = ev.target.closest('[data-action]'); const fn = el && inputActions[el.dataset.action]; if (fn) fn({ ...el.dataset }, el); });

// 다음 세트가 화면 밖이면 가운데로 부드럽게 옮긴다.
function scrollToNext() {
  requestAnimationFrame(() => {
    const el = document.querySelector('.set.next');
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 90 || r.bottom > window.innerHeight - 150) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

async function sessionMenu() {
  const s = store.state.session;
  if (!s) return;
  // 오늘 설정 바꾸기는 예전 '부위 바꾸기' 자리를 넓힌 것이다. 시간과 컨디션도 바꿔 그 자리에서 다시 짠다(2026-11-02 사용자 요청).
  const v = await choiceSheet('세션', [
    { value: 'add', icon: 'plus', label: '운동 추가' },
    { value: 'complete-all', icon: 'checks', label: '남은 세트 전부 계획대로 완료', hint: '운동이 끝난 뒤 몰아서 기록할 때' },
    { value: 'replan', group: 'setup', icon: 'replan', label: '오늘 설정 바꾸기', hint: '부위, 시간, 컨디션을 바꿔 계획을 다시 짭니다' },
    { value: 'date', group: 'setup', icon: 'calendar', label: '운동 날짜 바꾸기', hint: s.date },
    { value: 'discard', group: 'danger', icon: 'trash', label: '세션 버리기', danger: true },
  ]);
  if (v === 'add') return addExercise();
  if (v === 'complete-all') {
    if (await confirmSheet('아직 안 한 세트를 모두 지금 적힌 값대로 완료 처리할까요?', { ok: '완료 처리' })) run((st) => T.completeRemaining(st), (n) => `${n}세트를 완료 처리했습니다.`);
    return;
  }
  if (v === 'replan') return startFlow({ replan: true });
  if (v === 'discard') return actions.discard();
  if (v === 'date') {
    const r = await sheet(`<h3>운동 날짜</h3><p class="small">실제로 운동한 날짜로 저장됩니다.</p><input type="date" name="date" value="${esc(s.date)}"><div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">확인</button></div>`, { collect: (b) => b.querySelector('[name=date]').value });
    if (r) run((st) => T.setSessionDate(st, r.data), '운동 날짜를 바꿨습니다.');
  }
}

let swReg = null;
async function checkUpdate() {
  if (!swReg) { toast('이 환경에서는 업데이트 확인을 쓸 수 없습니다.'); return; }
  toast('업데이트 확인 중...');
  try {
    await swReg.update();
    if (swReg.installing || swReg.waiting) toast('새 버전을 받는 중입니다. 곧 자동으로 적용됩니다.', 4000);
    else toast('최신 버전입니다.');
  } catch { toast('업데이트를 확인하지 못했습니다. 인터넷 연결을 확인하세요.'); }
}

// 버전과 무관하게 남는 캐시 (sw.js 의 FONT_CACHE, IMG_CACHE). 업데이트 뒤에는 이 둘이 앱 캐시보다 앞에 나열된다.
const SHARED_CACHES = ['wc-fonts', 'wc-img'];
async function readVersion() {
  try { const ks = await caches.keys(); ui.version = ks.find((k) => k.startsWith('wc-') && !SHARED_CACHES.includes(k)) || null; } catch { ui.version = null; }
}

// ---------- GitHub 동기화 ----------
// 기록이 바뀌면 20초 뒤(입력이 몰리면 마지막 한 번만), 앱을 열거나 돌아올 때, 앱을 벗어날 때 동기화한다.
const sync = { busy: false, again: false, timer: null, error: null };
function syncCfg() { return loadSyncConfig(local); }
function syncView() { const c = syncCfg(); return c ? { repo: c.repo, at: c.at, error: sync.error, busy: sync.busy } : null; }
function scheduleSync(ms = 20000) {
  if (!syncCfg()) return;
  clearTimeout(sync.timer);
  sync.timer = setTimeout(() => runSync(), ms);
}
const SYNC_DONE = { push: '기록을 올렸습니다.', pull: 'PC에서 고친 기록을 받았습니다.', none: '이미 최신입니다.', same: '이미 최신입니다.', hold: '동기화를 보류했습니다.' };
async function runSync({ manual = false } = {}) {
  const cfg = syncCfg();
  if (!cfg) return;
  if (sync.busy) { sync.again = true; return; }
  clearTimeout(sync.timer);
  sync.busy = true;
  if (manual && ui.tab === 'settings') render();
  try {
    const r = await syncOnce({ cfg, store, resolve: askSyncConflict });
    if (syncCfg()) saveSyncConfig(local, r.cfg);
    sync.error = null;
    if (manual || r.action === 'pull') toast(SYNC_DONE[r.action]);
  } catch (e) {
    // 오프라인은 오류로 표시하지 않고 다음 기회에 다시 한다. 올리는 사이 원격이 바뀌었으면 바로 다시 시도.
    if (e.code !== 'offline' && e.code !== 'conflict') sync.error = e.message || '동기화하지 못했습니다.';
    if (e.code === 'conflict') sync.again = true;
    if (manual) toast(e.message || '동기화하지 못했습니다.', 4000);
  } finally {
    sync.busy = false;
    if (ui.tab === 'settings' && !sheetOpen()) render(); else renderStatus();
    if (sync.again) { sync.again = false; scheduleSync(1000); }
  }
}

// 사용자 확인은 상태를 바꾸기 전에 받는다 (known-issues 5). 다른 시트가 열려 있으면 이번엔 보류.
async function askSyncConflict() {
  if (sheetOpen()) return null;
  const v = await sheet(`<h3>기록이 양쪽에서 바뀌었어요</h3><p class="small">PC(GitHub 저장소)에서 고친 기록과, 이 폰에서 마지막 동기화 뒤 새로 쓴 기록이 둘 다 있습니다.</p><p class="small">PC 기록을 받으면 이 폰에서 새로 쓴 내용은 사라집니다. 이 폰 기록을 남겨도 PC에서 고친 내용은 저장소 이력에 남아 있습니다.</p>
    ${listHtml([{ value: 'push', label: '이 폰 기록 남기기' }, { value: 'pull', label: 'PC에서 고친 기록 받기' }, { value: 'hold', label: '나중에' }])}`);
  return v === 'push' || v === 'pull' ? v : null;
}

async function connectSync() {
  const cur = syncCfg();
  const r = await sheet(`<h3>GitHub 동기화 연결</h3>
    <p class="small">기록을 GitHub 비공개 저장소의 data.json 파일 하나에 저장합니다. 토큰은 이 폰에만 보관하고 백업 파일에는 넣지 않습니다.</p>
    <label class="field">저장소 (사용자명/저장소)<input type="text" name="repo" autocapitalize="off" autocomplete="off" spellcheck="false" value="${esc(cur?.repo || 'soomin007/workout-log')}"></label>
    <label class="field" style="margin-top:8px">토큰${cur ? ' (비워 두면 기존 토큰 사용)' : ''}<input type="password" name="token" autocomplete="off" placeholder="github_pat_로 시작" value=""></label>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">연결</button></div>`,
  { collect: (b) => ({ repo: b.querySelector('[name=repo]').value.trim(), token: b.querySelector('[name=token]').value.trim() }) });
  if (!r) return;
  const token = r.data.token || cur?.token;
  if (!validRepo(r.data.repo)) { toast('저장소는 "사용자명/저장소" 형식으로 적어 주세요.'); return; }
  if (!token) { toast('토큰을 붙여 넣어 주세요.'); return; }
  const cfg = { repo: r.data.repo, token, path: 'data.json', sha: null, revision: null, at: null };
  toast('연결 확인 중...');
  try { await fetchRemote(cfg); }
  catch (e) { toast(e.message || '연결하지 못했습니다.', 5000); return; }
  saveSyncConfig(local, cfg);
  sync.error = null;
  await runSync({ manual: true });
}

// PC 에서 연결한 뒤 폰 카메라로 찍어 같은 연결을 옮긴다. 토큰을 다시 입력하지 않게.
async function showTransferQR() {
  const cfg = syncCfg();
  if (!cfg) return;
  const { qrcode } = await import('./vendor/qrcode.js');
  const q = qrcode(0, 'M');
  q.addData(transferLink(location.origin + location.pathname, cfg));
  q.make();
  await sheet(`<h3>다른 기기 연결</h3><p class="small">폰 카메라로 찍으면 앱이 열리면서 같은 저장소로 연결됩니다.</p>
    <div class="qr" data-testid="sync-qr">${q.createSvgTag({ cellSize: 4, margin: 16, scalable: true })}</div>
    <p class="tiny">이 QR에는 토큰이 들어 있습니다. 다른 사람에게 보여 주지 마세요.</p>
    <div class="actions"><button class="btn primary" data-sheet-value="ok">닫기</button></div>`);
}

// 주소에 연결 정보가 있으면 먼저 주소창에서 지우고(기록·공유에 남지 않게) 연결할지 묻는다.
function takeTransferFromUrl() {
  if (!location.hash.startsWith('#sync=')) return null;
  const t = parseTransfer(location.hash);
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!t) toast('연결 링크를 읽지 못했습니다. QR을 다시 찍어 주세요.', 4000);
  return t;
}

// 앱이 이미 열린 채로 링크가 오면 새로 불러오지 않고 # 만 바뀐다.
window.addEventListener('hashchange', () => { const t = takeTransferFromUrl(); if (t) acceptTransfer(t); });

async function acceptTransfer(t) {
  const n = store.state.history.length;
  const ok = await confirmSheet(`이 기기를 GitHub 저장소 ${t.repo} 에 연결할까요? 이 기기의 기록 ${n}개는 저장소 상태를 보고 올리거나, 양쪽이 다르면 먼저 묻습니다.`, { ok: '연결' });
  if (!ok) return;
  const cur = syncCfg();
  if (!(cur && cur.repo === t.repo && cur.token === t.token)) saveSyncConfig(local, { repo: t.repo, token: t.token, path: 'data.json', sha: null, revision: null, at: null });
  sync.error = null;
  await runSync({ manual: true });
}

document.addEventListener('visibilitychange', () => {
  const c = syncCfg();
  if (!c) return;
  if (document.visibilityState === 'visible') runSync();
  else if (store.state.revision !== c.revision) runSync();
});

// ---------- 흐름 ----------
// 모든 시작은 이 확인 시트를 거친다: 지난번에 고른 시간·강도로 모르는 새 시작하지 않게
// 부위, 컨디션, 가능 시간, 강도를 오늘 값으로 고르게 한다 (2026-10-01 사용자 지적).
// replan: 세션 메뉴의 '오늘 설정 바꾸기'. 같은 시트를 지금 세션의 부위와 날짜, 집 설정으로 채워 열고,
// 고른 값으로 그 자리에서 다시 짠다. 세션을 버리고 처음부터 다시 만들던 번거로움을 없앤다(2026-11-02 사용자 요청).
async function startFlow({ part = null, home = false, extra = false, replan = false } = {}) {
  const cur = replan ? store.state.session : null;
  if (replan && !cur) return;
  if (cur) { part = cur.part; home = !!cur.home; extra = todaysHistory(store.state).length > 0; }
  const verb = cur ? '다시 짜기' : '시작';
  const rec = recommendPart(store.state, new Date(), { extra });
  const recPart = ['push', 'pull', 'lower', 'core'].includes(rec.part) ? rec.part : null;
  const promise = sheet(startSheetHtml(store.state, { part, rec: recPart, home, extra, replan: !!cur, date: cur ? cur.date : ui.newDate, why: cur?.overrideReason || '' }), {
    collect: (b) => {
      const v = (k) => b.querySelector(`.pick[data-k="${k}"] .chip.on`)?.dataset.v ?? null;
      return {
        part: v('part'), check: Object.fromEntries(['energy', 'minutes', 'intensity', 'upperDoms', 'lowerDoms', 'pain'].map((k) => [k, v(k)]).filter(([, x]) => x !== null)),
        home: b.querySelector('[name=home]').checked, date: b.querySelector('[name=date]').value, why: b.querySelector('[name=why]').value,
      };
    },
  });
  const form = document.querySelector('#sheet .startform');
  if (form) {
    const refresh = () => {
      const v = (k) => form.querySelector(`.pick[data-k="${k}"] .chip.on`)?.dataset.v ?? null;
      const missing = [...form.querySelectorAll('.pick[data-required]')].filter((g) => !g.querySelector('.chip.on')).length;
      const go = form.querySelector('[data-testid=start-go]');
      go.disabled = missing > 0;
      // 고른 시간과 강도는 괄호 대신 작은 둘째 줄로 보인다 (2026-11-22 문장 부호 덜기). 줄은 '부위 시작'과 둘째 줄 사이에서만 바뀐다
      go.innerHTML = missing ? esc(`${missing}개 더 고르면 ${verb}`)
        : `${nw(`${esc(PART_LABEL[v('part')])} ${verb}`)} <small class="go-sub">${nw(`${esc(v('minutes'))}분, ${esc(INTENSITY[v('intensity')])}`)}</small>`;
      const p = v('part');
      const warn = [
        v('energy') === 'very_tired' ? '매우 피곤한 날은 쉬는 편이 낫습니다. 한다면 가볍게 고르세요.' : null,
        ['lower', 'full'].includes(p) && v('lowerDoms') === '3' ? '하체 근육통이 심한 날입니다. 다른 부위나 휴식을 권합니다. 이 부위로 하면 가볍게 하는 방법을 안내합니다.' : null,
        ['push', 'pull', 'full'].includes(p) && v('upperDoms') === '3' ? '상체 근육통이 심한 날입니다. 다른 부위나 휴식을 권합니다. 이 부위로 하면 가볍게 하는 방법을 안내합니다.' : null,
        ['push', 'full'].includes(p) && v('pain') === 'shoulder' ? `어깨가 불편한 날의 ${p === 'full' ? '밀기 운동은' : 'Push 는'} 통증이 없는 범위에서만 하세요.` : null,
        ['lower', 'full'].includes(p) && v('pain') === 'knee' ? `무릎이 불편한 날의 ${p === 'full' ? '하체 운동은' : 'Lower 는'} 통증이 없는 범위에서만 하세요.` : null,
        p === 'full' && v('pain') === 'back' ? `허리가 불편한 날의 전신은 하체를 스쿼트 대신 ${tightName('레그 익스텐션')}으로 짭니다.` : null,
        // 정책 23절(12/4): 바를 등에 얹는 스쿼트와 불가리안을 빼고, 벤치까지만 앉는 박스 스쿼트 하나와 한 관절 운동으로 짠다.
        p === 'lower' && v('pain') === 'back' ? `허리가 불편한 날의 Lower 는 바를 등에 얹는 스쿼트 대신 벤치까지만 앉는 ${tightName('고블릿 박스 스쿼트')}와 무릎이나 엉덩이만 쓰는 운동으로 짭니다.` : null,
        v('intensity') === 'strength' && (['tired', 'very_tired'].includes(v('energy')) || (v('pain') && v('pain') !== 'none'))
          ? '피곤하거나 불편한 곳이 있는 날은 무거운 날보다 일반을 권합니다.' : null,
      ].filter(Boolean);
      const w = form.querySelector('[data-testid=start-warn]');
      w.textContent = warn.join(' ');
      w.classList.toggle('hidden', !warn.length);
    };
    form.addEventListener('click', (ev) => {
      const chip = ev.target.closest('.pick .chip');
      if (!chip) return;
      for (const x of chip.parentElement.querySelectorAll('.chip')) { x.classList.toggle('on', x === chip); x.setAttribute('aria-pressed', String(x === chip)); }
      refresh();
    });
    refresh();
  }
  const r = await promise;
  if (!r || r.value !== 'ok' || !r.data.part) return;
  const { data } = r;
  const hasData = !!store.state.session && T.sessionHasUserData(store.state);
  const ask = cur ? ['기록한 세트가 있습니다. 버리고 새 설정으로 다시 짤까요?', '버리고 다시 짜기'] : ['진행 중인 세션 기록이 있습니다. 버리고 새로 시작할까요?', '버리고 시작'];
  if (hasData && !(await confirmSheet(ask[0], { ok: ask[1], danger: true }))) return;
  const source = !extra && data.part === recPart && !data.why.trim() ? 'recommended' : 'manual';
  const date = data.date || ui.newDate || localISODate();
  // 오늘 할 부위 근육통이 '꽤 있음' 이상이면 가볍게 한 날을 제안한다 (정책 16절).
  let recovery = false;
  if (recoverySuggested(data.check, data.part)) {
    const sore = (k) => Number(data.check[k] ?? store.state.check[k]) >= 2;
    const where = data.part === 'full' ? (sore('upperDoms') && sore('lowerDoms') ? '상체와 하체' : sore('lowerDoms') ? '하체' : '상체')
      : data.part === 'lower' ? '하체' : '상체';
    const v = await sheet(`<h3>${where} 근육통이 있는 날이에요</h3><p class="small">가볍게 한 날로 하면 운동은 그대로 두고, 무게는 평소 처방의 약 ${Math.round(RECOVERY.pct * 100)}%, 운동마다 ${RECOVERY.sets}세트, ${RECOVERY.rir}회 이상 남기고 멈추도록 채워 둡니다. 이 날 기록은 다음 무게 처방에 쓰지 않습니다.</p>
      ${listHtml([{ value: 'recovery', label: '가볍게 한 날로 시작' }, { value: 'normal', label: '평소대로 시작' }])}`);
    if (!v) return;
    recovery = v === 'recovery';
  }
  run((s) => {
    T.setCheck(s, data.check);
    const opts = { part: data.part, source, date, overrideReason: data.why, home: data.home, recovery };
    if (cur && s.session) T.replanSession(s, { ...opts, discard: hasData });
    else T.createSession(s, opts);
  }, cur ? '고른 설정으로 계획을 다시 짰습니다.' : '');
  ui.newDate = null;
  window.scrollTo(0, 0);
}

// 한 줄 기록: 세트 무게·횟수를 몰아서 적는 칸. 숫자를 못 읽어도 적은 글을 버리지 않는다
// (2026-10-01: 메모를 여기 적었다가 오류와 함께 글이 사라졌다).
async function quickLine(uid, text = '', error = '') {
  const e = entry(uid);
  if (!e) return;
  const r = await sheet(`<h3>${esc(e.name)} 한 줄 기록</h3>
    ${error ? `<div class="warnbox" style="margin-top:0" data-testid="quick-error">${esc(error)}</div>` : ''}
    <p class="small">세트의 무게와 횟수를 한 번에 적는 칸입니다. 중량 다음 세트별 반복, 끝에 느낌(여유, 적당, 한계). 키보드 마이크로 말해도 됩니다. 입력한 세트는 완료로 표시됩니다.</p>
    <input type="text" name="t" autocomplete="off" enterkeyhint="done" placeholder="${e.loadMode === 'bodyweight' ? '예: 10 10 8 한계' : '예: 50 10 10 8 한계'}" value="${esc(text)}">
    <div class="tiny" style="margin-top:6px">느낀 점이나 통증은 '메모'에 적으세요.</div>
    <div class="actions">${error ? '<button class="btn" data-sheet-value="memo">이 글을 메모로 저장</button>' : '<button class="btn" data-sheet-value="__cancel">취소</button>'}<button class="btn primary" data-sheet-value="ok">기록</button></div>`,
  { collect: (b) => b.querySelector('[name=t]').value });
  if (!r) return;
  const t = r.data;
  if (!t.trim()) return;
  if (r.value === 'memo') {
    const cur = (entry(uid)?.memo || '').trim();
    run((s) => T.setMemo(s, uid, cur ? `${cur}\n${t.trim()}` : t.trim()), '메모로 저장했습니다.');
    return;
  }
  try {
    const res = store.commit((s) => applyQuickLine(s, uid, t));
    toast(`${res.count}세트를 기록했습니다.`);
  } catch (err) {
    return quickLine(uid, t, err.message || '숫자를 읽지 못했습니다.');
  }
}

// 중량 입력 시트의 '최근 무게' 칩: 오늘 이 운동에서 쓴 무게 + 지난 기록의 무게. 기억하지 않고 골라 누르게 한다.
// 무게 × 횟수 묶음 칩 (Leap 의 최근 사용): 오늘 한 세트 → 지난 기록 순, 중복 없이 6개
function recentCombos(e) {
  const pick = (z) => z.weight !== null && z.weight !== undefined && setReps(z) !== null;
  const today = e.sets.filter((z) => z.type !== 'warmup' && (z.done || z.touched) && pick(z)).reverse();
  const last = (lastPerformance(store.state, e.exerciseId)?.sets || []).filter((z) => z.type !== 'warmup' && pick(z));
  const out = [], seen = new Set();
  for (const z of [...today, ...last]) {
    const k = `${z.weight}:${setReps(z)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ weight: z.weight, reps: setReps(z), label: `${z.weight}kg × ${setReps(z)}${e.measure === 'seconds' ? '초' : '회'}` });
  }
  return out.slice(0, 6);
}

function recentWeights(e) {
  const today = e.sets.filter((z) => z.weight !== null && z.weight !== undefined && (z.done || z.touched)).map((z) => z.weight);
  const last = (lastPerformance(store.state, e.exerciseId)?.sets || []).filter((z) => z.weight !== null && z.weight !== undefined).map((z) => z.weight);
  return [...new Set([...today.reverse(), ...last])].slice(0, 6);
}

async function editMemo(uid) {
  const e = entry(uid);
  if (!e) return;
  const t = await textSheet(`${e.name} 메모`, e.memo, { placeholder: '자극, 통증, 자세, 좌우 차이, 추천이 이상했던 점', multiline: true });
  if (t === null) return;
  // 끝난 운동을 펼쳐서 메모했으면 저장과 함께 다시 접는다. 느낌 버튼을 두 번 눌러 접던 우회로가 필요 없게 한다(2026-11-02).
  ui.expanded.delete(uid);
  run((s) => T.setMemo(s, uid, t));
}

function stepValue(d) {
  const e = entry(d.uid); const z = e?.sets[+d.i];
  if (!z) return;
  const dir = +d.d;
  let v;
  if (d.f === 'weight') {
    const step = e.increment > 0 ? e.increment : e.loadMode === 'bodyweight' ? 2.5 : 1;
    // 처음 하는 운동처럼 중량이 비어 있으면 0부터 누르게 하지 않고 바로 숫자 입력을 연다.
    if (z.weight === null && e.loadMode !== 'bodyweight') return actions.num(d);
    const cur = z.weight ?? 0;
    v = Math.max(0, Math.round((cur + dir * step) * 100) / 100);
    if (e.loadMode === 'bodyweight' && v === 0) v = null;
  } else {
    const step = e.measure === 'seconds' ? 5 : 1;
    const cur = z[d.f] ?? (d.f === 'reps' ? e.prescription?.reps ?? e.range[0] : z.reps ?? e.range[0]);
    v = Math.max(0, cur + dir * step);
  }
  run((s) => T.editSet(s, d.uid, +d.i, d.f, v));
}

async function exerciseMenu(uid) {
  const e = entry(uid);
  if (!e) return;
  // 항목은 5개 안팎으로 둔다: 교체 사유와 순서 이동은 다음 시트에서 고른다 (known-issues 23).
  // 오늘 이 운동에 쓰는 것과 다음 세션에도 남는 설정, 삭제를 묶음으로 나눈다 (2026-11-02, 다 똑같이 생겨 알아보기 어렵다는 지적).
  const v = await choiceSheet(e.name, [
    { value: 'swap', icon: 'swap', label: '운동 변경' },
    { value: 'move', icon: 'move', label: '순서 바꾸기', disabled: store.state.session.exercises.length < 2 },
    { value: 'memo', icon: 'memo', label: e.memo ? '메모 수정' : '메모 남기기' },
    { value: 'pref', group: 'pref', icon: 'pref', label: '이 운동 기본값 설정', hint: '다음 세션에도 적용' },
    { value: 'remove', group: 'danger', icon: 'trash', label: '오늘 세션에서 삭제', danger: true },
  ]);
  if (!v) return;
  if (v === 'swap') return swapExercise(uid);
  if (v === 'move') return moveExerciseTo(uid);
  if (v === 'memo') return editMemo(uid);
  if (v === 'pref') return editPref(e.exerciseId);
  if (v === 'remove') {
    if (T.entryHasUserData(e) && !(await confirmSheet('이 운동에 기록이 있습니다. 그래도 삭제할까요?', { ok: '삭제', danger: true }))) return;
    run((s) => T.removeExercise(s, uid));
  }
}

// 운동 상세 시트(설명과 기록 탭). 탭 전환은 시트 안에서만 처리한다.
function openExerciseDetail(id) {
  const p = sheet(exerciseDetailHtml(store.state, id));
  const root = document.querySelector('#sheet .ex-detail');
  root?.addEventListener('click', (ev) => {
    const b = ev.target.closest('.seg [data-pane]');
    if (!b) return;
    root.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
    root.querySelectorAll('.pane').forEach((x) => x.classList.toggle('hidden', x.dataset.pane !== b.dataset.pane));
  });
  return p;
}

// 시간형 운동의 다음 세트를 타이머로 하고, 끝나면 그 시간으로 완료 처리한다.
async function holdSet(uid) {
  const e = entry(uid);
  const i = e?.sets.findIndex((z) => z.type !== 'warmup' && !z.done);
  if (!e || i < 0) return;
  const secs = holdSeconds(e, e.sets[i]);
  const r = await runHold({ title: e.name, seconds: secs, unilateral: e.unilateral, leftFirst: store.state.settings.leftFirst !== false });
  if (!r) return;
  run((s) => T.recordHold(s, uid, i, r), () => (r.secs !== undefined ? `${r.secs}초 기록` : `왼쪽 ${r.left ?? '-'}초, 오른쪽 ${r.right ?? '-'}초 기록`));
}

// 토스트는 글만 받아 .nw 를 못 쓴다. 그립 이름은 항목 안의 공백을 줄바꿈 없는 공백으로 바꿔 쉼표 뒤에서만 꺾이게 한다.
const tightName = (name) => String(name).split(', ').map((p) => p.split(' ').join(String.fromCharCode(0xA0))).join(', ');

async function pickGrip(uid) {
  const e = entry(uid);
  const grips = gripsFor(e?.exerciseId);
  if (!grips) return;
  const done = e.sets.some((z) => z.done);
  const v = await sheet(gripSheetHtml(e, grips, done));
  if (!v) return;
  run((s) => T.setGrip(s, uid, v), (ne) => `${tightName(gripById(ne.exerciseId, ne.grip)?.name)}(으)로 바꿨습니다. 처방도 이 그립 기록 기준입니다.`);
}

async function confirmReplace(e) {
  const done = e.sets.some((z) => z.done);
  if (done) return confirmSheet('완료한 세트는 지금 운동 기록으로 남기고, 남은 세트를 새 운동으로 이어서 할까요?', { ok: '이어서 하기' });
  if (e.sets.some((z) => z.touched) || (e.memo || '').trim()) return confirmSheet('아직 완료하지 않은 입력값을 버리고 교체할까요?', { ok: '교체', danger: true });
  return true;
}

// 대체 후보 목록 아래에 교체 사유(기구 사용 불가, 헬스장에 없음, 직접 입력)를 함께 둔다.
async function swapExercise(uid) {
  const e = entry(uid);
  const cands = replacementCandidates(store.state, e);
  const id = await choiceSheet(`${e.name} 대신`, [
    ...cands.map((x) => ({ value: x.id, label: x.name, hint: `${x.sameSlot ? '같은 동작' : '다른 역할'}, ${MODE_LABEL[x.mode]}, ${x.range[0]}~${x.range[1]}${x.measure === 'seconds' ? '초' : '회'}` })),
    { value: '__unavail', group: 'why', label: '오늘 기구 사용 불가', hint: '같은 동작의 다른 운동으로 자동 교체' },
    { value: '__unavail-perm', group: 'why', label: '이 헬스장에 없음 (항상 제외)' },
    { value: '__custom', group: 'why', label: '실제로 한 운동 이름 입력', hint: '목록에 없는 운동으로 바꾸기' },
  ], { note: cands.length ? '' : '오늘 세션과 겹치지 않는 대체 후보가 없습니다.' });
  if (!id) return;
  if (id === '__custom') return customExercise(uid);
  if (id === '__unavail' || id === '__unavail-perm') {
    if (T.entryHasUserData(e) && e.sets.some((z) => !z.done && z.touched) && !(await confirmSheet('아직 완료하지 않은 입력값은 버리고 교체합니다. 계속할까요?'))) return;
    const name = e.name;
    return run((s) => T.markUnavailable(s, uid, { persistent: id === '__unavail-perm' }), (ne) => (ne ? `${name} 대신 ${ne.name}(으)로 바꿨습니다.` : '같은 동작의 대체 운동이 없습니다. 운동 변경이나 자동 보완을 써 보세요.'));
  }
  if (!(await confirmReplace(e))) return;
  run((s) => T.replaceExercise(s, uid, id), (ne) => `${ne.name}(으)로 바꿨습니다.`);
}

// 갈 자리를 한 번 누르면 바로 옮긴다(위로나 아래로를 여러 번 누르지 않게).
async function moveExerciseTo(uid) {
  const xs = store.state.session.exercises;
  const idx = xs.findIndex((x) => x.uid === uid);
  const v = await choiceSheet('어디로 옮길까요?', xs.map((x, i) => ({ value: String(i), label: `${i + 1}. ${x.name}`, hint: i === idx ? '지금 위치' : i < idx ? '이 운동 앞으로' : '이 운동 뒤로', disabled: i === idx })));
  if (v === undefined || v === null || v === '') return;
  run((s) => T.moveExercise(s, uid, +v), (ch) => (ch?.length ? `순서가 바뀌어 ${ch.map((e) => e.name).join(', ')} 목표를 다시 잡았습니다.` : ''));
}

async function customExercise(uid) {
  const e = entry(uid);
  const r = await sheet(`<h3>실제로 한 운동</h3>
    <label class="field">이름<input type="text" name="name" autocomplete="off" value=""></label>
    <div class="grid2" style="margin-top:8px">
      <label class="field">중량 방식<select name="mode">${LOAD_MODES.map(([v, l]) => `<option value="${v}"${v === e.loadMode ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">증량 단위 kg<input type="number" name="inc" step="0.5" min="0" value="${e.increment}"></label>
      <label class="field">목표 최소<input type="number" name="lo" min="1" value="${e.range[0]}"></label>
      <label class="field">목표 최대<input type="number" name="hi" min="1" value="${e.range[1]}"></label>
      <label class="field">기본 휴식(초)<input type="number" name="rest" min="30" step="15" value="${e.rest}"></label>
      <label class="field">좌우 따로<select name="uni"><option value="0">아니오</option><option value="1"${e.unilateral ? ' selected' : ''}>예</option></select></label>
    </div>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">바꾸기</button></div>`,
  { collect: (b) => Object.fromEntries([...b.querySelectorAll('[name]')].map((x) => [x.name, x.value])) });
  if (!r || !r.data.name.trim() || !(await confirmReplace(e))) return;
  const f = r.data;
  // 사용자 운동 생성과 교체를 한 커밋으로: 교체가 실패하면 사용자 운동도 남지 않는다.
  run((s) => {
    // 전신 세션에서는 바꾸려는 운동의 원래 부위로 만든다(정책 25절)
    const part = s.session.part === 'full' ? e.part || profileFor(s, e.exerciseId)?.part || 'push' : s.session.part;
    const x = T.createCustomExercise(s, { name: f.name, part, role: e.slot, primary: [...e.primary], secondary: [...e.secondary], compound: e.compound, mode: f.mode, inc: f.inc, range: [+f.lo, +f.hi], rest: +f.rest, unilateral: f.uni === '1', measure: e.measure });
    return T.replaceExercise(s, uid, x.id);
  }, (ne) => `${ne.name}(으)로 바꿨습니다.`);
}

async function addExercise() {
  const s = store.state.session;
  let picked = () => [];
  const p = sheet(addExercisesHtml(store.state, s), { collect: () => picked() });
  const root = document.querySelector('#sheet .add-sheet');
  if (root) picked = bindAddSheet(root);
  const chosen = await p;
  if (!chosen) return;
  if (chosen.value === 'add') {
    const ids = chosen.data;
    if (ids.length) run((st) => ids.map((id) => T.addExercise(st, id)), (es) => `${es.map((e) => e.name).join(', ')} 추가`);
    return;
  }
  if (chosen.value !== '__new') return;
  // 전신 세션은 하체, 밀기, 당기기의 자리와 근육을 모두 보이고, 고른 역할의 부위로 만든다(정책 25절).
  const partsHere = s.part === 'full' ? FULL_PARTS : [s.part];
  const slots = partsHere.flatMap((p) => [...(CORE_SLOTS[p] || []), ...(OPTIONAL_SLOTS[p] || [])]);
  const muscles = s.part === 'full' ? FULL_PARTS.flatMap((p) => PART_MUSCLES[p]) : PART_MUSCLES[s.part] || ['core'];
  const partOfRole = (role) => partsHere.find((p) => [...(CORE_SLOTS[p] || []), ...(OPTIONAL_SLOTS[p] || [])].includes(role)) || partsHere[0];
  const r = await sheet(`<h3>새 운동 만들기</h3>
    <label class="field">이름<input type="text" name="name" autocomplete="off"></label>
    <div class="grid2" style="margin-top:8px">
      <label class="field">역할<select name="role">${slots.map((x) => `<option value="${x}">${slotName(x)}</option>`).join('')}</select></label>
      <label class="field">주동근<select name="pm"><option value="">선택 안 함</option>${muscles.map((m) => `<option value="${m}">${MUSCLE_LABEL[m] || m}</option>`).join('')}</select></label>
      <label class="field">중량 방식<select name="mode">${LOAD_MODES.map(([x, l]) => `<option value="${x}"${x === 'machine' ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">증량 단위 kg<input type="number" name="inc" step="0.5" min="0" value="2.5"></label>
      <label class="field">목표 최소<input type="number" name="lo" min="1" value="8"></label>
      <label class="field">목표 최대<input type="number" name="hi" min="1" value="12"></label>
      <label class="field">기본 휴식(초)<input type="number" name="rest" min="30" step="15" value="90"></label>
      <label class="field">좌우 따로<select name="uni"><option value="0">아니오</option><option value="1">예</option></select></label>
      <label class="field">복합운동<select name="compound"><option value="0">아니오</option><option value="1">예</option></select></label>
    </div>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">만들고 추가</button></div>`,
  { collect: (b) => Object.fromEntries([...b.querySelectorAll('[name]')].map((x) => [x.name, x.value])) });
  if (!r) return;
  const f = r.data;
  run((st) => {
    const x = T.createCustomExercise(st, { name: f.name, part: partOfRole(f.role), role: f.role, primary: f.pm ? [f.pm] : [], mode: f.mode, inc: f.inc, range: [+f.lo, +f.hi], rest: +f.rest, unilateral: f.uni === '1', compound: f.compound === '1' });
    return T.addExercise(st, x.id);
  }, (e) => `${e.name} 추가`);
}

async function editPref(exerciseId) {
  const p = profileFor(store.state, exerciseId);
  if (!p) return;
  const r = await sheet(`<h3>${esc(p.name)} 기본값</h3><p class="small">여기서 바꾼 값만 다음 세션에도 유지됩니다. 오늘 코치가 늘린 휴식은 저장되지 않습니다.</p>
    <div class="grid2">
      <label class="field">중량 방식<select name="loadMode">${LOAD_MODES.map(([v, l]) => `<option value="${v}"${v === p.mode ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field">증량 단위 kg<input type="number" name="increment" step="0.5" min="0" value="${p.inc}"></label>
      <label class="field">기본 휴식(초)<select name="rest">${[45, 60, 75, 90, 120, 150, 180, 210, 240, 300].map((x) => `<option value="${x}"${x === p.rest ? ' selected' : ''}>${x}초</option>`).join('')}</select></label>
      <label class="field">좌우 따로<select name="unilateral"><option value="0">아니오</option><option value="1"${p.unilateral ? ' selected' : ''}>예</option></select></label>
      <label class="field">목표 최소<input type="number" name="lo" min="1" value="${p.range[0]}"></label>
      <label class="field">목표 최대<input type="number" name="hi" min="1" value="${p.range[1]}"></label>
    </div>
    <p class="tiny" style="margin-top:6px">한쪽당: 한쪽에 꽂은 원판만 적습니다(스미스, 레그프레스). 원판 합계: 양쪽 원판을 더해 적습니다(싱글 레그프레스). 증량 단위도 같은 기준입니다.</p>
    <div class="actions"><button class="btn" data-sheet-value="reset">기본값으로</button><button class="btn primary" data-sheet-value="ok">저장</button></div>`,
  { collect: (b) => Object.fromEntries([...b.querySelectorAll('[name]')].map((x) => [x.name, x.value])) });
  if (!r) return;
  if (r.value === 'reset') { run((s) => { const since = s.prefs[exerciseId]?.since; delete s.prefs[exerciseId]; if (since) s.prefs[exerciseId] = { since }; }, '기본값으로 되돌렸습니다. 새로 만드는 세션부터 적용됩니다.'); return; }
  const f = r.data;
  const lo = Math.max(1, +f.lo || 1), hi = Math.max(lo, +f.hi || lo);
  run((s) => T.setPref(s, exerciseId, { loadMode: f.loadMode, increment: Math.max(0, +f.increment || 0), rest: +f.rest, unilateral: f.unilateral === '1', range: [lo, hi] }), '저장했습니다.');
}

async function finishSession() {
  const s = store.state.session;
  if (T.countWorkSets(s) === 0 && !(await confirmSheet('완료한 본세트가 없습니다. 그래도 저장할까요?', { ok: '저장' }))) return;
  // 평소보다 확실히 가볍게 했으면 다음 처방에 쓸지 묻는다 (정책 16절). 묻지 않는 날은 평소 기록.
  let lightExercises = null;
  const lt = s.recovery ? { suggest: false } : lighterThanUsual(store.state, s);
  if (lt.suggest) {
    const rows = lt.lighter.map((x) => `<div class="small"><b>${esc(x.name)}</b> 평소 ${x.was}kg, 오늘 ${x.now}kg</div>`).join('');
    const v = await sheet(`<h3>오늘은 가볍게 한 날인가요?</h3>${rows}<p class="small">가볍게 저장하면 위 운동만 다음 무게를 평소 기록에서 이어 잡습니다. 나머지 운동은 오늘 기록으로 처방합니다. 기록과 주간 세트에는 모두 남습니다.</p>
      ${listHtml([{ value: 'light', label: '위 운동만 가볍게 저장' }, { value: 'normal', label: '평소 기록으로 저장 (다음 처방에 반영)' }])}`);
    if (!v) return;
    if (v === 'light') lightExercises = lt.lighter.map((x) => x.exerciseId);
  }
  const sum = run((st) => T.finishSession(st, { lightExercises }));
  if (!sum) return;
  const lines = sum.exercises.map((x) => `<div class="small"><b>${esc(x.name)}</b> ${x.sets.map((z) => `${z.weight ?? ''}${z.weight !== null ? '×' : ''}${z.reps ?? '-'}`).join(' / ')}</div>`).join('');
  await sheet(`<h3>${esc(PART_LABEL[sum.part])} 완료, ${sum.workSets}세트, ${sum.durationSec ? `${Math.round(sum.durationSec / 60)}분` : '시간 모름'}</h3>${lines}${sum.light ? '<p class="small">가볍게 한 날로 저장했습니다. 가볍게 한 운동의 다음 무게는 평소 기록에서 이어 잡습니다. 기록 탭의 기록 수정에서 바꿀 수 있습니다.</p>' : ''}<div class="actions"><button class="btn primary" data-sheet-value="ok">확인</button></div>`);
}

async function logPT() {
  const r = await sheet(`<h3>PT 기록</h3>
    <label class="field">날짜<input type="date" name="date" value="${localISODate()}"></label>
    <div class="small" style="margin-top:8px">주요 부위 (여러 개 가능)</div>
    <div class="row">${['push', 'pull', 'lower', 'core'].map((p) => `<label class="chip"><input type="checkbox" name="part" value="${p}"> ${PART_LABEL[p]}</label>`).join('')}</div>
    ${Object.keys(EMPHASIS).map((p) => `<div class="pt-emph" data-part="${p}" data-testid="pt-emph-${p}"><div class="small">${PART_LABEL[p]}에서 주로 한 부위</div>
      <div class="row"><label class="chip"><input type="radio" name="emph-${p}" value="" checked> 골고루</label>${EMPHASIS[p].map((x) => `<label class="chip"><input type="radio" name="emph-${p}" value="${x.id}"> ${esc(x.label)}</label>`).join('')}</div></div>`).join('')}
    <label class="field" style="margin-top:8px">메모<textarea name="note" autocomplete="off" placeholder="예: 스쿼트, 스미스 스쿼트, 불가리안"></textarea></label>
    <div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">저장</button></div>`,
  { collect: (b) => ({ date: b.querySelector('[name=date]').value, parts: [...b.querySelectorAll('[name=part]:checked')].map((x) => x.value), note: b.querySelector('[name=note]').value,
    emphasis: Object.fromEntries(Object.keys(EMPHASIS).map((p) => [p, b.querySelector(`[name=emph-${p}]:checked`)?.value || null])) }) });
  if (!r) return;
  run((s) => T.logPT(s, { date: r.data.date, parts: r.data.parts, note: r.data.note, emphasis: r.data.emphasis }), 'PT 기록을 저장했습니다.');
}

async function editHistory(id) {
  const h = store.state.history.find((x) => x.id === id);
  if (!h) return;
  const r = await sheet(`<h3>기록 수정</h3>
    <div class="grid2"><label class="field">날짜<input type="date" name="date" value="${esc(h.date)}"></label>
    <label class="field">부위<select name="part">${['push', 'pull', 'lower', 'core', ...(h.source === 'pt' ? [] : ['full'])].map((p) => `<option value="${p}"${p === h.part ? ' selected' : ''}>${PART_LABEL[p]}</option>`).join('')}</select></label>
    <label class="field">운동 시간(분)<input type="number" name="min" min="0" max="600" inputmode="numeric" enterkeyhint="done" placeholder="모름" value="${h.durationSec ? Math.round(h.durationSec / 60) : ''}"></label></div>
    ${h.source === 'pt' ? '' : `<label class="setting" style="margin-top:8px"><span>가볍게 한 날 (다음 무게 처방에 쓰지 않음)</span><input type="checkbox" name="light"${h.light ? ' checked' : ''}></label>`}
    ${h.source === 'pt' && EMPHASIS[h.part] ? `<label class="field" style="margin-top:8px">주로 한 부위<select name="emph"><option value="">골고루</option>${EMPHASIS[h.part].map((x) => `<option value="${x.id}"${h.emphasis === x.id ? ' selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>` : ''}
    <div class="actions"><button class="btn danger" data-sheet-value="delete">삭제</button><button class="btn primary" data-sheet-value="ok">저장</button></div>`,
  { collect: (b) => ({ date: b.querySelector('[name=date]').value, part: b.querySelector('[name=part]').value, min: b.querySelector('[name=min]').value, light: !!b.querySelector('[name=light]')?.checked, emph: b.querySelector('[name=emph]')?.value }) });
  if (!r) return;
  if (r.value === 'delete') {
    if (await confirmSheet(`${h.date} ${PART_LABEL[h.part]} 기록과 연결된 운동 기록을 삭제할까요?`, { ok: '삭제', danger: true })) run((s) => T.deleteHistory(s, id), '삭제했습니다.');
    return;
  }
  run((s) => { if (r.data.date !== h.date) T.updateHistoryDate(s, id, r.data.date); if (r.data.part !== h.part) T.updateHistoryPart(s, id, r.data.part); T.setHistoryDuration(s, id, r.data.min === '' ? null : +r.data.min); if (h.source !== 'pt' && r.data.light !== !!h.light) T.setHistoryLight(s, id, r.data.light); if (r.data.emph !== undefined && r.data.part === h.part) T.setHistoryEmphasis(s, id, r.data.emph || null); }, '수정했습니다.');
}

function download(name, text, type) {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = u; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

function exportJSON() {
  store.commit((s) => { s.lastBackup = new Date().toISOString(); });
  download(`workout_coach_${localISODate()}.json`, store.exportJSON(), 'application/json;charset=utf-8');
}

async function onImportFile(ev) {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  if (store.state.session && T.sessionHasUserData(store.state) && !(await confirmSheet('진행 중인 세션이 있습니다. 백업으로 덮어쓸까요?', { ok: '덮어쓰기', danger: true }))) return;
  try {
    const notes = store.importJSON(await f.text());
    await sheet(`<h3>복원 완료</h3>${notes.length ? `<ul class="reasons">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<div class="small">그대로 복원했습니다.</div>'}<div class="actions"><button class="btn primary" data-sheet-value="ok">확인</button></div>`);
  } catch (e) {
    toast(e.message || '복원하지 못했습니다.', 4000);
  }
}

// ui.wakeLock 은 사용자가 켜 둔 뜻, wakeLockHandle 은 지금 잡고 있는 잠금이다. 브라우저는 화면을 벗어나면 잠금을 풀어 주므로
// 그때는 뜻을 남겨 두고 돌아올 때 다시 잡는다. 화면에 있는데 풀렸으면(절전 모드 등) 꺼진 것으로 보여 준다.
async function acquireWakeLock() {
  try {
    const h = await navigator.wakeLock.request('screen');
    h.addEventListener('release', () => {
      if (wakeLockHandle !== h) return;
      wakeLockHandle = null;
      if (document.visibilityState === 'visible') { ui.wakeLock = false; render(); }
    });
    wakeLockHandle = h;
    return true;
  } catch { return false; }
}
async function toggleWakeLock() {
  if (ui.wakeLock) {
    ui.wakeLock = false;
    const h = wakeLockHandle;
    wakeLockHandle = null;
    await h?.release?.();
  } else if (await acquireWakeLock()) ui.wakeLock = true;
  else toast('이 브라우저에서는 화면 켜짐 유지를 쓸 수 없습니다.');
  render();
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible') {
    // 잠긴 동안 알림에서 기록한 세트를 먼저 넣는다. 그래야 아래의 '끝내지 않은 운동' 확인이 마지막 기록 시각을 바르게 본다.
    await drainNotice();
    refreshNotices(() => { if (ui.tab === 'settings' && !sheetOpen()) render(); });
    if (ui.wakeLock && !wakeLockHandle && !(await acquireWakeLock())) ui.wakeLock = false;
    render();
    askStaleSession();
  }
});

// 마지막 활동 후 오래 지난 세션이 열려 있으면 먼저 묻는다 (종료를 잊은 경우).
let staleAsking = false;
async function askStaleSession() {
  const info = T.staleSessionInfo(store.state);
  if (!info || staleAsking || sheetOpen()) return;
  staleAsking = true;
  const last = new Date(info.lastAt);
  const when = `${last.getMonth() + 1}/${last.getDate()} ${String(last.getHours()).padStart(2, '0')}:${String(last.getMinutes()).padStart(2, '0')}`;
  const hours = info.idleMin >= 120 ? `${Math.floor(info.idleMin / 60)}시간` : `${info.idleMin}분`;
  const v = await sheet(`<h3>끝내지 않은 운동이 있어요</h3><p class="small">${nw(`${esc(info.date)} ${esc(PART_LABEL[info.part])},`)} ${nw(`완료 ${info.workSets}세트,`)} ${nw('마지막 기록')} ${nw(when)} ${nw(`(${hours} 전)`)}</p><p class="small">저장하면 운동 시간은 마지막 기록까지로 계산됩니다. 안 한 세트가 있으면 먼저 이어서 기록해도 됩니다.</p>
    ${listHtml([{ value: 'save', label: info.workSets ? '저장하고 종료' : '기록 없이 저장하고 종료' }, { value: 'continue', label: '이어서 기록하기' }, { value: 'discard', group: 'danger', label: '버리기', danger: true }])}`);
  staleAsking = false;
  if (v === 'save') return finishSession();
  if (v === 'discard') { if (await confirmSheet('이 세션의 기록을 모두 버릴까요?', { ok: '버리기', danger: true })) run((s) => T.discardSession(s), '세션을 버렸습니다.'); return; }
  if (v === 'continue') run((s) => { s.session.lastActivityAt = Date.now(); });
}

// ---------- 업데이트 ----------
// 새 버전 서비스 워커가 활성화되면(controllerchange) 세션 중이 아닐 때 바로 새로고침, 세션 중이면 배지만 띄운다.
// 로컬 개발 서버에서는 캐시가 방해되므로 ?sw 를 붙였을 때만 등록한다.
function registerServiceWorker() {
  const local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (!('serviceWorker' in navigator) || (local && !location.search.includes('sw'))) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    swReg = reg;
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    if (!store.state.session) { location.reload(); return; }
    ui.updateReady = true;
    renderStatus();
  });
}

// ---------- 뒤로가기 ----------
// 시트가 열려 있으면 시트만 닫고(dom.js), 기록·설정 탭이면 오늘 탭으로, 오늘 탭이면 한 번 더 눌러야 종료.
// 크롬은 사용자 조작 없이 쌓은 기록을 뒤로가기에서 건너뛰므로, 가드는 첫 터치 때 쌓는다.
let guardArmed = false;
function armBackGuard() {
  if (guardArmed || sheetOpen()) return;
  history.pushState({ guard: true }, '');
  guardArmed = true;
}
document.addEventListener('pointerdown', armBackGuard, { capture: true });
window.addEventListener('popstate', () => {
  if (handleSheetBack()) return;
  guardArmed = false;
  if (ui.tab !== 'today') { actions.tab({ tab: 'today' }); armBackGuard(); return; }
  toast('뒤로 버튼을 한 번 더 누르면 종료됩니다.', 2000);
});
// 안드로이드 앱에서는 뒤로 가기가 @capacitor/app 을 거쳐 온다. 기록이 있으면 같은 popstate 로 넘기고, 없으면 앱을 내린다(ui/native.js).
initBackButton();

// ---------- 시작 ----------
(async () => {
  // 안드로이드 앱이면 알림 채널을 만들고 알림 권한을 묻는다 (크롬에서는 아무 일도 없다). 첫 렌더보다 먼저 준비를 걸어 둔다.
  initWorkoutNotice(() => drainNotice());
  initNotices(() => { if (ui.tab === 'settings' && !sheetOpen()) render(); });
  const notes = await store.load();
  if (navigator.storage?.persist) {
    try { ui.storage.persisted = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { ui.storage.persisted = false; }
  }
  render();
  // 앱이 꺼져 있던 동안 알림에서 기록한 세트를 넣는다 ('끝내지 않은 운동' 확인보다 먼저)
  await drainNotice();
  if (notes.length) toast(notes[0], 4000);
  const incoming = takeTransferFromUrl();
  if (incoming) acceptTransfer(incoming); // 연결 확인 시트가 먼저 뜨고, 끝난 세션 확인은 다음 복귀 때
  askStaleSession();
  if (!incoming) runSync();
  registerServiceWorker();
  readVersion().then(() => { if (ui.tab === 'settings') render(); });
})();

