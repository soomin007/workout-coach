// 화면 공용 도우미: 이스케이프, 토스트, 바텀시트 (prompt/confirm 대체).

export function esc(x) {
  return String(x ?? '').replace(/[&<>'"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
}

// 끊기면 뜻이 흐려지는 짧은 묶음을 .nw 로 감싼다(s 는 이미 이스케이프한 HTML).
// 묶음은 가장 좁은 폭(320)에서 한 줄에 들어가는 길이만 잡는다. 더 길면 nowrap 이 칸 밖으로 넘친다.
export const nw = (s) => `<span class="nw">${s}</span>`;

// 한국어 문장이 보조 용언과 매인 이름씨 앞에서 꺾이지 않게 두 낱말 사이 공백을 줄바꿈 없는 공백으로 바꾼다
// ("고칠 / 수 있습니다", "올려 / 둡니다", "쓰지 / 않습니다", "여유 있게 / 합니다"). 2026-11-22 줄바꿈 실측에서 나온 자리들이다.
// 글로만 보이는 문구(처방, 코칭, 운동 설명, 추천 이유)에만 쓴다. 입력칸 값과 사용자가 쓴 메모에는 쓰지 않는다(저장될 때 공백이 바뀐다).
const NB = String.fromCharCode(0xa0);
const GLUE = [
  [/(\S) 수 (있|없)/g, `$1${NB}수${NB}$2`], // 할 수 있다, 갈 수 없다
  [/(\S[아어여워와해춰져쳐켜려]) (두|둡|둔|둬|놓|놔|내|냅|낸|주|줍|준|줘|보|봅|본|버리|버립|잡|있)/g, `$1${NB}$2`], // 올려 둡니다, 밀어 냅니다, 낮춰 잡았습니다, 받쳐 줘서
  [/(^|[\s(])(한|두|세|네) 번/g, `$1$2${NB}번`], // 양쪽 한 번씩 (11/30 숄더 탭 안내가 320 폭에서 "양쪽 한 / 번씩이"로 꺾였다)
  [/(\S지(?:만|는|도)?) (않|못)/g, `$1${NB}$2`], // 쓰지 않습니다, 비틀리지만 않으면
  [/(\S게) (합|하|해|둡|두|됩|되)/g, `$1${NB}$2`], // 여유 있게 합니다, 길게 둡니다
  [/(\d)(kg)? × (\d)/g, `$1$2${NB}×${NB}$3`], // 60kg × 7회 (11/23 범위 변경 안내가 1440 폭에서 "60kg × / 7회"로 꺾였다)
  [/(\d(?:kg|회|초)) 그대로/g, `$1${NB}그대로`], // 42.5kg 그대로 (12/3 피곤한 날 처방 문구가 1440 폭에서 "42.5kg / 그대로"로 꺾였다)
  [/여유 있/g, `여유${NB}있`], // 여유 있게 (같은 날 320 폭에서 "여유 / 있게"로 꺾였다)
  [/가장 가벼운 칸/g, `가장${NB}가벼운${NB}칸`], // 12/18 케이블 레터럴 주의할 점이 360 폭에서 "가장 / 가벼운", 390 폭에서 "가벼운 / 칸"으로 꺾였다
];
export function glue(s) {
  let out = String(s ?? '');
  for (const [re, to] of GLUE) out = out.replace(re, to);
  return out;
}
// 글로만 보이는 문구를 HTML 로 넣을 때: 이스케이프한 뒤 위 묶음을 붙인다
export const escText = (x) => glue(esc(x));

// 쉼표로 잇는 메타 줄: 항목 사이에서만 꺾고, 쉼표는 앞 항목 끝에 붙여 줄 첫머리로 가지 않게 한다.
// 항목 하나가 한 줄보다 길면 ['앞 덩어리', '뒤 덩어리']처럼 배열로 미리 나눠 넘긴다.
export function joinMeta(xs) {
  return xs.map((x, i) => {
    const parts = Array.isArray(x) ? x : [x];
    return parts.map((p, k) => nw(`${esc(p)}${i < xs.length - 1 && k === parts.length - 1 ? ',' : ''}`)).join(' ');
  }).join(' ');
}

let toastTimer = null;
// action: { label, run } 이면 글 옆에 버튼을 붙인다(세트 삭제의 되돌리기). 누르면 바로 닫힌다.
export function toast(msg, ms = 2200, action = null) {
  if (!msg) return;
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label; b.dataset.testid = 'toast-action';
    b.addEventListener('click', () => { clearTimeout(toastTimer); el.classList.remove('show', 'has-action'); action.run(); }, { once: true });
    el.append(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show', 'has-action'), ms);
}

// 바텀시트. html 을 넣고, [data-sheet-value] 버튼을 누르면 그 값으로 resolve. 배경을 누르면 null.
// collect(root) 가 있으면 값과 함께 { value, data: collect(root) } 로 resolve.
//
// 뒤로가기: 시트가 열리면 방문 기록을 하나 쌓고, 뒤로가기(popstate)는 시트만 닫는다.
// 버튼으로 닫을 때는 쌓은 기록을 history.back() 으로 되돌리며, 그 popstate 는 무시한다.
// 되돌리기가 끝나기 전에 다음 시트가 열리면 기록이 꼬이므로 settle 을 기다린 뒤 쌓는다.
let pending = null;
let hasEntry = false;
let ignorePop = 0;
let settle = Promise.resolve();
let settleResolve = null;

function pushEntry() {
  settle.then(() => {
    if (pending && !hasEntry) { history.pushState({ sheet: true }, ''); hasEntry = true; }
  });
}

// popstate 에서 호출. 시트 관련으로 처리했으면 true.
export function handleSheetBack() {
  if (ignorePop > 0) {
    ignorePop--;
    if (ignorePop === 0 && settleResolve) { settleResolve(); settleResolve = null; }
    return true;
  }
  if (pending) { hasEntry = false; pending(null, { fromBack: true }); return true; }
  return false;
}

export function sheetOpen() { return !!pending; }

export function sheet(html, { collect = null } = {}) {
  const bd = document.getElementById('sheet');
  const box = bd.querySelector('.sheet');
  if (pending) pending(null, { replacing: true });
  box.innerHTML = html;
  bd.classList.remove('hidden');
  return new Promise((resolve) => {
    const done = (v, { replacing = false, fromBack = false } = {}) => {
      pending = null;
      if (!replacing) {
        bd.classList.add('hidden');
        bd.onclick = null;
        box.innerHTML = '';
        if (hasEntry && !fromBack) {
          hasEntry = false;
          ignorePop++;
          settle = new Promise((r) => { settleResolve = r; });
          history.back();
        }
      }
      resolve(v);
    };
    pending = done;
    pushEntry();
    bd.onclick = (ev) => {
      if (ev.target === bd) { done(null); return; }
      const b = ev.target.closest('[data-sheet-value]');
      if (!b) return;
      const value = b.dataset.sheetValue;
      if (value === '__cancel') { done(null); return; }
      done(collect ? { value, data: collect(box) } : value);
    };
    // 키패드의 완료(Enter)를 누르면 시트의 주 버튼을 누른 것으로 처리한다 (여러 줄 입력칸은 제외).
    box.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing || ev.target.tagName !== 'INPUT') return;
      const ok = box.querySelector('.btn.primary[data-sheet-value]');
      if (!ok) return;
      ev.preventDefault();
      ok.click();
    };
    const first = box.querySelector('input,textarea');
    // 그 사이 사용자가 다른 칸을 눌렀으면 포커스를 빼앗지 않는다 (빼앗으면 입력이 엉뚱한 칸으로 간다)
    if (first) setTimeout(() => { if (!box.contains(document.activeElement)) first.focus(); }, 60);
  });
}

export function closeSheet() {
  if (pending) pending(null);
}

export async function confirmSheet(message, { ok = '확인', cancel = '취소', danger = false } = {}) {
  const v = await sheet(`<h3>${esc(message)}</h3><div class="actions"><button class="btn" data-sheet-value="__cancel">${esc(cancel)}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-sheet-value="ok">${esc(ok)}</button></div>`);
  return v === 'ok';
}

// 메뉴 항목 앞 아이콘 (24 칸 선 그림). 글을 끝까지 읽지 않아도 항목을 찾게 한다(2026-11-02, 애플 HIG 메뉴 지침).
// 뜻이 분명한 그림만 쓴다. 맞는 그림이 없는 항목은 아이콘을 달지 않는다.
const ICON_PATHS = {
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  move: 'M8 20V4M4 8l4-4 4 4M16 4v16M12 16l4 4 4-4',
  memo: 'M4 20v-4L15 5l4 4L8 20zM13 7l4 4',
  pref: 'M4 6h8M16 6h4M12 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 12h2M10 12h10M6 12a2 2 0 1 0 4 0a2 2 0 1 0-4 0M4 18h10M18 18h2M14 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  plus: 'M12 5v14M5 12h14',
  checks: 'M7 12l5 5L22 7M2 12l5 5M12 12l5-5',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  replan: 'M20 11A8.1 8.1 0 0 0 4.5 9M4 5v4h4M4 13a8.1 8.1 0 0 0 15.5 2M20 19v-4h-4',
  // 버튼 안 아이콘. 체크, 재생, 점 세 개 같은 글자 글리프는 글꼴마다 모양이 달라 쓰지 않고 여기서 그린다(2026-11-09 디자인 규칙)
  check: 'M5 12.5l4.5 4.5L19 7',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M7.5 5h3v14h-3zM13.5 5h3v14h-3z',
  more: 'M3.5 12a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M10.1 12a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0M16.7 12a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0',
  backspace: 'M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zM17.5 9.5l-5 5M12.5 9.5l5 5',
};
const SOLID_ICONS = new Set(['play', 'pause', 'more']); // 선이 아니라 면으로 채우는 그림
// cls: 메뉴 항목 앞은 'li-icon'(기본), 버튼 안은 'ico'
export const iconSvg = (k, cls = 'li-icon') => (ICON_PATHS[k] ? `<svg class="${cls}${SOLID_ICONS.has(k) ? ' solid' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[k]}"/></svg>` : '');

// 선택 목록. item: { value, label, hint, icon, danger, disabled, group }.
// group 이 바뀌는 곳에서 상자를 나눈다: 자주 쓰는 동작과 다음에도 남는 설정, 지우는 동작을 떼어 놓아 모양으로 구분한다.
// 같은 묶음 안에서는 아이콘을 모두 달거나 모두 뺀다. 지우는 동작(danger)은 빨간 글자로 맨 아래 묶음에 둔다.
export function listHtml(items) {
  const groups = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    if (g && g.key === (it.group ?? null)) g.items.push(it);
    else groups.push({ key: it.group ?? null, items: [it] });
  }
  const row = (it) => `<button data-sheet-value="${esc(it.value)}"${it.danger ? ' class="danger"' : ''}${it.disabled ? ' disabled' : ''}>${iconSvg(it.icon)}<span class="li-text">${esc(it.label)}${it.hint ? `<span class="tiny">${esc(it.hint)}</span>` : ''}</span></button>`;
  return `<div class="list">${groups.map((g) => `<div class="list-group">${g.items.map(row).join('')}</div>`).join('')}</div>`;
}

export async function choiceSheet(title, items, { note = '' } = {}) {
  return sheet(`<h3>${esc(title)}</h3>${note ? `<p class="small">${esc(note)}</p>` : ''}${listHtml(items)}<div class="actions"><button class="btn" data-sheet-value="__cancel">닫기</button></div>`);
}

// 숫자 입력 시트: 화면 키패드(Leap 방식, 폰 키보드를 띄우지 않는다) + 최근 칩.
// recent: 최근 값 칩(누르면 그 값). combos: [{ label, weight, reps }] 무게 × 횟수 칩(누르면 둘 다).
// 반환: 숫자 | null(비우기) | { weight, reps }(묶음 칩) | undefined(취소나 잘못된 값).
export async function numberSheet(title, value, { step = 'any', suffix = '', zeroLabel = '', recent = [], combos = [] } = {}) {
  const chipRow = (label, items) => (items.length ? `<div class="tiny" style="margin-top:4px">${label}</div><div class="row recent-vals" style="margin:4px 0 8px">${items}</div>` : '');
  const chips = chipRow('최근 사용', combos.map((c, i) => `<button class="chip" data-sheet-value="c:${i}">${esc(c.label)}</button>`).join(''))
    || chipRow('최근 무게', recent.map((x) => `<button class="chip" data-sheet-value="v:${esc(x)}">${esc(x)}</button>`).join(''));
  const dec = step !== '1';
  const key = (k, cls = '') => `<button type="button" class="key${cls}" data-key="${k}"${k === 'back' ? ' aria-label="지우기"' : ''}>${k === 'back' ? iconSvg('backspace', 'ico') : k}</button>`;
  const pad = `<div class="keypad">${['1', '2', '3'].map((k) => key(k)).join('')}${key('back', ' fn')}${['4', '5', '6'].map((k) => key(k)).join('')}<button type="button" class="key fn" data-key="kbd" aria-label="폰 키보드로 입력">자판</button>${['7', '8', '9'].map((k) => key(k)).join('')}<button class="key ok btn primary" data-sheet-value="ok">확인</button>${dec ? key('.') : '<span></span>'}${key('0')}<button class="key fn" data-sheet-value="clear">비우기</button></div>`;
  const p = sheet(`<h3>${esc(title)}</h3>${zeroLabel ? `<p class="small">${esc(zeroLabel)}</p>` : ''}${chips}<div class="row num-display"><input type="text" inputmode="none" enterkeyhint="done" autocomplete="off" name="n" value="${value ?? ''}" style="flex:1"><span class="small">${esc(suffix)}</span></div>${pad}`,
    { collect: (b) => b.querySelector('[name=n]').value });
  const box = document.querySelector('#sheet .sheet');
  const input = box.querySelector('[name=n]');
  let fresh = true; // 첫 숫자는 기존 값을 바꿔 쓴다 (Leap 처럼 값이 선택된 상태)
  box.querySelector('.keypad').addEventListener('click', (ev) => {
    const k = ev.target.closest('[data-key]')?.dataset.key;
    if (!k) return;
    if (k === 'kbd') { input.inputMode = dec ? 'decimal' : 'numeric'; input.focus(); return; }
    let v = fresh ? '' : input.value;
    fresh = false;
    if (k === 'back') v = v.slice(0, -1);
    else if (k === '.') { if (!v.includes('.')) v = (v || '0') + '.'; }
    else v += k;
    input.value = v;
  });
  input.addEventListener('input', () => { fresh = false; });
  const r = await p;
  if (!r) return undefined;
  if (r.value === 'clear') return null;
  if (r.value.startsWith('v:')) return Number(r.value.slice(2));
  if (r.value.startsWith('c:')) { const c = combos[+r.value.slice(2)]; return c ? { weight: c.weight, reps: c.reps } : undefined; }
  const raw = String(r.data).replace(/\.$/, '');
  const n = Number(raw);
  return raw === '' ? null : Number.isFinite(n) && n >= 0 ? n : undefined;
}

export async function textSheet(title, value = '', { placeholder = '', hint = '', multiline = false } = {}) {
  const input = multiline
    ? `<textarea name="t" autocomplete="off" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input type="text" name="t" autocomplete="off" enterkeyhint="done" placeholder="${esc(placeholder)}" value="${esc(value)}">`;
  const r = await sheet(`<h3>${esc(title)}</h3>${hint ? `<p class="small">${esc(hint)}</p>` : ''}${input}<div class="actions"><button class="btn" data-sheet-value="__cancel">취소</button><button class="btn primary" data-sheet-value="ok">확인</button></div>`, { collect: (b) => b.querySelector('[name=t]').value });
  return r ? r.data : null;
}
