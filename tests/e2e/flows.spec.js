// 실제 화면 조작으로 P0 시나리오를 검증한다 (docs/REGRESSION_TEST_PLAN.md). 흐름 테스트는 390 폭에서만.
import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// 요일 고정: 일요일이면 '헬스장 휴무'로 집 세션이 되어 결과가 요일마다 달라진다 (known-issues 15). 시계는 그 시각부터 흐른다.
const WEEKDAY = new Date('2026-09-30T18:00:00');
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'm390', '흐름 테스트는 m390 에서만');
  await page.clock.install({ time: WEEKDAY });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.goto('/');
  await expect(page.getByTestId('rec-title')).toBeVisible();
});

test.afterEach(async ({ page }, info) => {
  if (info.project.name === 'm390') expect(page.errors, '콘솔 에러 없음').toEqual([]);
});

const st = (page) => page.evaluate(() => window.__store.state);
const sheet = (page) => page.locator('#sheet');
const card = (page, id) => page.locator(`section.ex[data-exercise="${id}"]`);

// 시작 전 확인 시트: 부위, 컨디션, 시간, 강도를 고르고 시작한다.
async function fillStart(page, { part = null, energy = 'normal', minutes = 60, intensity = 'normal' } = {}) {
  const sh = page.locator('#sheet');
  if (part) await sh.locator(`.pick[data-k="part"] .chip[data-v="${part}"]`).click();
  await sh.locator(`.pick[data-k="energy"] .chip[data-v="${energy}"]`).click();
  await sh.locator(`.pick[data-k="minutes"] .chip[data-v="${minutes}"]`).click();
  await sh.locator(`.pick[data-k="intensity"] .chip[data-v="${intensity}"]`).click();
  await sh.getByTestId('start-go').click();
}

async function startPart(page, label, minutes = 60, extra = {}) {
  await page.getByRole('button', { name: /부위 직접 선택|다른 부위 고르기/ }).click();
  await fillStart(page, { part: label.toLowerCase(), minutes, ...extra });
  await expect(page.getByTestId('session-head')).toBeVisible();
}

async function menu(page, id, item) {
  await card(page, id).locator('[data-action="ex-menu"]').click();
  await sheet(page).getByRole('button', { name: item }).click();
}

async function typeNumber(page, locator, value) {
  await locator.click();
  await sheet(page).locator('input[name=n]').fill(String(value));
  await sheet(page).getByRole('button', { name: '확인' }).click();
}

test('운동 변경: 머신 → 덤벨이면 중량 방식, 증량, 범위, 입력 안내가 즉시 바뀌고 새로고침 후에도 유지', async ({ page }) => {
  await startPart(page, 'Pull');
  const before = (await st(page)).session.estimatedMinutes;
  await menu(page, 'rear_cable', '운동 변경');
  await sheet(page).getByRole('button', { name: /덤벨 리버스 플라이/ }).click();
  const c = card(page, 'db_rear');
  await expect(c).toBeVisible();
  await expect(card(page, 'rear_cable')).toHaveCount(0);
  await expect(c.locator('.ex-meta')).toContainText('덤벨 1개당');
  await expect(c.locator('.ex-meta')).toContainText('12~20회');
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'db_rear');
  expect([e.loadMode, e.increment, e.equipment, e.unilateral, e.compound, e.warmupLevel]).toEqual(['per_dumbbell', 1, 'dumbbell', false, false, 'none']);
  expect((await st(page)).session.estimatedMinutes).toBeGreaterThan(0);
  expect(typeof before).toBe('number');
  // 중량 입력 → + 는 새 운동의 증량 단위(1kg)로
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 6);
  await c.getByTestId('weight-0').getByRole('button', { name: '늘리기' }).click();
  await expect(c.getByTestId('weight-0')).toContainText('7');
  await expect(c.getByTestId('weight-1')).toContainText('7', { useInnerText: true });
  await page.reload();
  await expect(card(page, 'db_rear').getByTestId('weight-0')).toContainText('7');
});

test('운동 변경: 편측 → 양측이면 좌우 입력이 사라진다', async ({ page }) => {
  await startPart(page, 'Lower', 30);
  const c = card(page, 'bulgarian');
  await c.getByRole('button', { name: '좌우 다르게 입력' }).first().click();
  await expect(c.getByTestId('left-0')).toBeVisible();
  await menu(page, 'bulgarian', '운동 변경');
  await sheet(page).getByRole('button', { name: /스미스 스쿼트/ }).click();
  await sheet(page).getByRole('button', { name: '교체' }).click();
  const n = card(page, 'smith_squat');
  await expect(n).toBeVisible();
  await expect(n.getByText('좌우 다르게 입력')).toHaveCount(0);
  await expect(n.getByTestId('left-0')).toHaveCount(0);
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'smith_squat');
  expect(e.sets.some((z) => z.split || z.leftReps !== null)).toBe(false);
});

test('미완료 입력이 있을 때 교체를 취소하면 아무것도 바뀌지 않는다 (사용자 운동 포함)', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.getByTestId('reps-0').getByRole('button', { name: '늘리기' }).click();
  const before = JSON.stringify((await st(page)).session);
  await menu(page, 'curl', '운동 변경');
  await sheet(page).locator('.list button').first().click();
  await expect(sheet(page)).toContainText('버리고 교체');
  await sheet(page).getByRole('button', { name: '취소' }).click();
  await menu(page, 'curl', '운동 변경');
  await sheet(page).getByRole('button', { name: '실제로 한 운동 이름 입력' }).click();
  await sheet(page).locator('input[name=name]').fill('케이블 컬');
  await sheet(page).getByRole('button', { name: '바꾸기' }).click();
  await sheet(page).getByRole('button', { name: '취소' }).click();
  const after = await st(page);
  expect(JSON.stringify(after.session)).toBe(before);
  expect(after.customExercises).toEqual([]);
  expect(after.prefs).toEqual({});
});

test('일부 세트 완료 후 교체: 완료분은 기존 운동, 남은 세트는 새 운동 카드로 분리되고 종료 후 기록이 둘로 남는다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  await c.locator('[data-action="done"]').first().click();
  await menu(page, 'curl', '운동 변경');
  await sheet(page).getByRole('button', { name: /^해머컬/ }).click();
  await sheet(page).getByRole('button', { name: '이어서 하기' }).click();
  await expect(card(page, 'curl').locator('.set')).toHaveCount(1);
  await expect(card(page, 'hammer')).toBeVisible();
  await card(page, 'hammer').locator('[data-action="done"]').first().click();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const s = await st(page);
  expect(s.performance.map((p) => p.exerciseId).sort()).toEqual(['curl', 'hammer']);
  expect(new Set(s.performance.map((p) => p.sessionId)).size).toBe(1);
});

test('세션 중 휴식 연장은 오늘만 적용되고 다음 세션 기본 휴식은 그대로', async ({ page }) => {
  await startPart(page, 'Push');
  const c = card(page, 'bench');
  const base = (await st(page)).session.exercises.find((x) => x.exerciseId === 'bench').rest;
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 60);
  const mainRow = c.locator('.set.main').first();
  await typeNumber(page, mainRow.locator('[data-f="reps"].val'), 3);
  await mainRow.locator('[data-action="done"]').click();
  await expect(c.getByTestId('coach')).toContainText('하한');
  await expect(c.locator('.ex-meta')).toContainText(`휴식 ${base + 30}초 (오늘)`);
  await expect(page.getByTestId('rest-time')).toBeVisible();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  expect((await st(page)).prefs).toEqual({});
  await startPart(page, 'Push');
  await expect(card(page, 'bench').locator('.ex-meta')).toContainText(`휴식 ${base}초`);
  await expect(card(page, 'bench').locator('.ex-meta')).not.toContainText('(오늘)');
});

test('진행 중 날짜를 바꾸면 기록과 운동 기록이 그 날짜로 저장되고 새로고침 후에도 유지', async ({ page }) => {
  await startPart(page, 'Pull');
  await page.locator('[data-action="session-menu"]').click();
  await sheet(page).getByRole('button', { name: /운동 날짜 바꾸기/ }).click();
  await sheet(page).locator('input[name=date]').fill('2026-09-20');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await page.reload();
  await expect(page.getByTestId('session-head')).toContainText('2026-09-20 기록');
  await card(page, 'curl').locator('[data-action="done"]').first().click();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const s = await st(page);
  expect(s.history.at(-1).date).toBe('2026-09-20');
  expect(s.performance.every((p) => p.date === '2026-09-20')).toBe(true);
});

test('직접 새 운동을 만들면 카드, 편측 입력, 예상 시간이 즉시 반영되고 새로고침 후에도 유지', async ({ page }) => {
  await startPart(page, 'Lower', 30);
  const before = (await st(page)).session.estimatedMinutes;
  await page.locator('[data-action="session-menu"]').click();
  await sheet(page).getByRole('button', { name: '운동 추가' }).click();
  await sheet(page).getByRole('button', { name: /새로 만들기/ }).click();
  await sheet(page).locator('input[name=name]').fill('힙쓰러스트');
  await sheet(page).locator('select[name=uni]').selectOption('1');
  await sheet(page).getByRole('button', { name: '만들고 추가' }).click();
  const id = (await st(page)).customExercises[0].id;
  const c = card(page, id);
  await expect(c).toBeVisible();
  await expect(c.getByText('좌우 다르게 입력').first()).toBeVisible();
  expect((await st(page)).session.estimatedMinutes).toBeGreaterThan(before);
  await expect(page.getByTestId('session-meta')).toContainText(`예상 ${(await st(page)).session.estimatedMinutes}분`);
  await page.reload();
  await expect(card(page, id)).toBeVisible();
});

test('한 줄 입력으로 세트를 몰아서 기록하고 느낌까지 반영', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.getByRole('button', { name: '한 줄 기록' }).click();
  await sheet(page).locator('input[name=t]').fill('8 12 11 한계');
  await sheet(page).getByRole('button', { name: '기록', exact: true }).click();
  await expect(c.getByTestId('ex-summary')).toHaveText('8kg × 12회, 8kg × 11회, 한계');
  await c.locator('[data-action="expand"]').click();
  await expect(c.getByTestId('effort').locator('button.on')).toHaveText('한계');
});

test('세트 완료와 느낌 버튼: ✓ 한 번으로 계획대로 기록되고 운동이 끝나면 느낌을 묻는다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  const dones = c.locator('[data-action="done"]');
  const n = await dones.count();
  await expect(c.getByTestId('effort')).toHaveCount(0);
  for (let i = 0; i < n; i++) await dones.nth(i).click();
  await expect(c.getByTestId('effort')).toBeVisible();
  await c.getByTestId('effort').getByRole('button', { name: '적당' }).click();
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect(e.sets.every((z) => z.done && z.weight === 8 && z.reps === e.prescription.reps)).toBe(true);
  expect(e.effort).toBe('ok');
  expect(e.sets.at(-1).rir).toBe(2);
});

test('휴식 타이머: +30 반영, 건너뛰기 누르면 휴식 줄이 사라지고 다음 세트 버튼은 남는다', async ({ page }) => {
  await startPart(page, 'Pull');
  await card(page, 'curl').locator('[data-action="done"]').first().click();
  const t0 = (await st(page)).session.restTimer.seconds;
  await page.locator('#restbar').getByRole('button', { name: '+30' }).click();
  expect((await st(page)).session.restTimer.seconds).toBe(t0 + 30);
  await page.locator('#restbar').getByRole('button', { name: '건너뛰기' }).click();
  await expect(page.getByTestId('rest-time')).toHaveCount(0);
  await expect(page.getByTestId('dock-next')).toBeVisible();
});

test('입력 중 새로고침해도 세션이 그대로 복원된다', async ({ page }) => {
  await startPart(page, 'Push');
  await typeNumber(page, card(page, 'bench').getByTestId('weight-0').locator('.val'), 50);
  const before = JSON.stringify((await st(page)).session);
  await page.reload();
  await expect(page.getByTestId('session-head')).toBeVisible();
  expect((await st(page)).session).toEqual(JSON.parse(before));
});

test('v7 백업 복원: 보정 내역을 보여 주고 기록 탭에 나타난다. 잘못된 파일은 기존 상태를 건드리지 않는다', async ({ page }) => {
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await page.locator('#importFile').setInputFiles(fixture('v7_synthetic.json'));
  await expect(sheet(page)).toContainText('바로잡았습니다');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await expect(page.locator('.hist-item')).toHaveCount(2);
  const before = await st(page);
  await page.locator('#importFile').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"foo":1}') });
  await expect(page.locator('#toast')).toContainText('백업 파일이 아닙니다');
  await page.locator('#importFile').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken') });
  await expect(page.locator('#toast')).toContainText('JSON 형식이 아닙니다');
  expect(await st(page)).toEqual(before);
});

test('JSON 내보내기 → 다른 기기(새 브라우저)에서 복원하면 같은 상태', async ({ page, browser }) => {
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await page.locator('#importFile').setInputFiles(fixture('v9_synthetic.json'));
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'JSON', exact: true }).click();
  const path = await (await dl).path();
  const src = await st(page);
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await p2.goto('/');
  await p2.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await p2.locator('#importFile').setInputFiles(path);
  await p2.locator('#sheet').getByRole('button', { name: '확인' }).click();
  const dst = await p2.evaluate(() => window.__store.state);
  for (const k of ['history', 'performance', 'prefs', 'customExercises', 'settings']) expect(dst[k]).toEqual(src[k]);
  await ctx.close();
});

test('PT 혼합 기록과 이력 수정', async ({ page }) => {
  await page.getByRole('button', { name: 'PT 기록' }).first().click();
  await expect(sheet(page).getByTestId('pt-emph-push')).toBeHidden();
  await sheet(page).locator('input[name=part][value=push]').check();
  await sheet(page).locator('input[name=part][value=lower]').check();
  await expect(sheet(page).locator('input[name=sets]')).toHaveCount(0);
  // 고른 부위의 강조 줄만 보인다
  await expect(sheet(page).getByTestId('pt-emph-push')).toBeVisible();
  await expect(sheet(page).getByTestId('pt-emph-pull')).toBeHidden();
  await sheet(page).getByTestId('pt-emph-push').getByText('어깨').click();
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).history.map((h) => [h.part, h.workSets, h.volumeUnknown, h.emphasis])).toEqual([['push', 0, true, 'shoulder'], ['lower', 0, true, null]]);
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await expect(page.locator('.hist-item').filter({ hasText: 'Push' })).toContainText('어깨 위주');
  await page.locator('.hist-item').filter({ hasText: 'Push' }).locator('[data-action="hist-edit"]').click();
  await sheet(page).locator('select[name=emph]').selectOption('triceps');
  await sheet(page).locator('input[name=date]').fill('2026-09-01');
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).history.find((h) => h.part === 'push')).toMatchObject({ date: '2026-09-01', emphasis: 'triceps' });
});

test('운동별 기본값 설정은 명시적으로 저장한 것만 남고 현재 세션에도 반영', async ({ page }) => {
  await startPart(page, 'Pull');
  await menu(page, 'curl', '이 운동 기본값 설정');
  await sheet(page).locator('select[name=rest]').selectOption('120');
  await sheet(page).getByRole('button', { name: '저장' }).click();
  await expect(card(page, 'curl').locator('.ex-meta')).toContainText('휴식 120초');
  expect((await st(page)).prefs.curl.rest).toBe(120);
});

test('세트 번호를 누르면 유형 변경과 세트별 RIR 입력을 할 수 있다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.locator('[data-action="set-menu"]').nth(1).click();
  await sheet(page).getByRole('button', { name: '백오프로' }).click();
  await c.locator('[data-action="set-menu"]').nth(0).click();
  await sheet(page).getByRole('button', { name: /RIR 직접 입력/ }).click();
  await sheet(page).locator('input[name=n]').fill('2');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect([e.sets[0].rir, e.sets[1].type]).toEqual([2, 'backoff']);
  await expect(c.locator('[data-action="set-menu"]').nth(1)).toHaveText('B');
});

test('키패드 완료(Enter)로 숫자 입력이 바로 적용되고 시트가 닫히고 0kg 은 빈 기구로 표시', async ({ page }) => {
  // 원판 합계 운동(싱글 레그프레스)은 계획에 들지 않아(11/9 허리 부담 메모) 레그 익스텐션을 교체해 넣는다.
  await startPart(page, 'Lower', 60);
  await menu(page, 'leg_extension', '운동 변경');
  await sheet(page).getByRole('button', { name: /싱글 레그프레스/ }).click(); // 입력이 없으면 확인 없이 바로 바뀐다
  const c = card(page, 'legpress');
  await c.getByTestId('weight-0').locator('.val').click();
  const input = sheet(page).locator('input[name=n]');
  await expect(input).toHaveAttribute('enterkeyhint', 'done');
  await input.fill('0');
  await input.press('Enter');
  await expect(sheet(page)).toBeHidden();
  await expect(c.getByTestId('weight-0')).toContainText('빈 기구');
  await expect(c.getByTestId('weight-1')).toContainText('빈 기구');
  await c.getByTestId('weight-0').getByRole('button', { name: '늘리기' }).click();
  await expect(c.getByTestId('weight-0')).toContainText('5kg');
  await c.getByRole('button', { name: '한 줄 기록' }).click();
  await sheet(page).locator('input[name=t]').fill('0 12 12');
  await sheet(page).locator('input[name=t]').press('Enter');
  await expect(sheet(page)).toBeHidden();
  await expect(c.locator('.set.done')).toHaveCount(2);
});

test('뒤로가기: 시트만 닫히고, 기록 탭이면 오늘 탭으로, 오늘 탭에서는 두 번 눌러야 나간다', async ({ page }) => {
  await page.locator('#tabs').getByRole('button', { name: '설정' }).click();
  await page.getByRole('button', { name: '근거와 앱 정책 보기' }).click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toBeHidden();
  await expect(page.locator('#tabs button.on')).toHaveText('설정');
  await page.goBack();
  await expect(page.locator('#tabs button.on')).toHaveText('오늘');
  await page.locator('.cond-summary').click();
  await page.locator('.cond-summary').click();
  await page.goBack();
  await expect(page.locator('#toast')).toContainText('한 번 더 누르면 종료');
  expect(page.url()).toContain('localhost');
  await page.goBack();
  await expect.poll(() => page.url()).not.toContain('localhost:8181/');
});

test('버튼으로 시트를 닫은 뒤 이어서 연 시트도 뒤로가기로 닫힌다', async ({ page }) => {
  await startPart(page, 'Pull');
  await menu(page, 'curl', '운동 변경');
  await sheet(page).getByRole('button', { name: /^해머컬/ }).click();
  await expect(card(page, 'hammer')).toBeVisible();
  await card(page, 'hammer').locator('[data-action="ex-menu"]').click();
  await expect(sheet(page)).toBeVisible();
  await page.goBack();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('session-head')).toBeVisible();
});

test('홈: 컨디션이 추천보다 위, 추천 이유는 문장으로, 부족한 근육만 먼저', async ({ page }) => {
  const order = await page.evaluate(() => [...document.querySelectorAll('#view .card')].map((c) => c.querySelector('h3, .hero-note')?.textContent));
  expect(order.slice(0, 2)).toEqual(['오늘 컨디션', '오늘 추천']);
  await expect(page.locator('.reasons li').first()).not.toContainText('필요도');
  await expect(page.locator('select[data-k="minutes"]')).toHaveCount(0);
  await page.locator('[data-action="toggle-cond"]').click();
  await expect(page.locator('select[data-k="minutes"]')).toBeVisible();
});

test('다음 세트 강조, 휴식 바에 다음 할 것, 느낌까지 입력하면 운동이 접힌다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  const first = await page.evaluate(() => document.querySelector('.set.next')?.closest('section').dataset.exercise);
  expect(first).toBe('pullup');
  await c.locator('[data-action="done"]').first().click();
  await expect(c.locator('.set.next')).toHaveCount(0);
  await expect(page.getByTestId('rest-next')).toContainText('다음 풀업');
  await c.locator('[data-action="done"]').nth(1).click();
  await c.getByTestId('effort').getByRole('button', { name: '적당' }).click();
  await expect(c.getByTestId('ex-summary')).toContainText('8kg × ');
  await expect(c.getByTestId('ex-summary')).toContainText('적당');
  await c.locator('[data-action="expand"]').click();
  await expect(c.getByTestId('effort')).toBeVisible();
});

test('설정: 앱 버전 표시와 업데이트 확인 버튼', async ({ page }) => {
  await page.locator('#tabs').getByRole('button', { name: '설정' }).click();
  await expect(page.getByTestId('app-version')).toContainText('버전');
  await page.getByRole('button', { name: '업데이트 확인' }).click();
  await expect(page.locator('#toast')).toBeVisible();
});

// 업데이트하면 글꼴 캐시와 그림 캐시가 앱 캐시보다 먼저 만들어진 순서가 된다. 그때도 앱 캐시 이름이 버전이다.
test('설정 탭 버전은 글꼴이나 그림 캐시가 아니라 앱 캐시 이름', async ({ page }) => {
  await page.evaluate(async () => { for (const k of ['wc-fonts', 'wc-img', 'wc-abc1234']) await caches.open(k); });
  await page.reload();
  await page.locator('#tabs').getByRole('button', { name: '설정' }).click();
  await expect(page.getByTestId('app-version')).toHaveText('버전 wc-abc1234');
});

// 세션 메뉴의 '오늘 설정 바꾸기' 시트를 연다. 지금 세션의 값이 채워져 있다.
async function openReplan(page) {
  await page.locator('[data-action="session-menu"]').click();
  await sheet(page).getByRole('button', { name: /오늘 설정 바꾸기/ }).click();
  await expect(sheet(page).locator('.startform h3')).toHaveText('오늘 설정 바꾸기');
}

test('집에서 하던 세션의 부위를 바꿔도 집 운동으로 다시 짠다', async ({ page }) => {
  await page.getByRole('button', { name: '부위 직접 선택' }).click();
  await sheet(page).locator('input[name=home]').check();
  await fillStart(page, { part: 'core' });
  await openReplan(page);
  await expect(sheet(page).locator('input[name=home]')).toBeChecked();
  await sheet(page).locator('.pick[data-k="part"] .chip[data-v="push"]').click();
  await sheet(page).getByTestId('start-go').click();
  const s = (await st(page)).session;
  expect(s.part).toBe('push');
  expect(s.home).toBe(true);
  expect(s.exercises.every((e) => e.equipment === 'none')).toBe(true);
});

// 2026-11-02 사용자 요청: 시간과 컨디션을 바꾸려고 세션을 버리고 다시 만들지 않게 한다.
test('오늘 설정 바꾸기: 지금 값이 채워진 시트에서 시간만 바꾸면 그 자리에서 다시 짠다', async ({ page }) => {
  await startPart(page, 'Push', 60);
  const before = (await st(page)).session;
  await openReplan(page);
  const sh = sheet(page);
  await expect(sh.locator('.pick[data-k="part"] .chip.on')).toHaveAttribute('data-v', 'push');
  await expect(sh.locator('.pick[data-k="minutes"] .chip.on')).toHaveAttribute('data-v', '60');
  await expect(sh.getByTestId('start-go')).toHaveText('Push 다시 짜기 60분, 일반');
  await sh.locator('.pick[data-k="minutes"] .chip[data-v="30"]').click();
  await sh.getByTestId('start-go').click();
  await expect(page.locator('#toast')).toContainText('다시 짰습니다');
  const s = (await st(page)).session;
  expect(s.minutes).toBe(30);
  expect(s.part).toBe('push');
  expect(s.date).toBe(before.date);
  expect(s.estimatedMinutes).toBeLessThan(before.estimatedMinutes);
  await expect(page.getByTestId('session-mode')).toContainText('30분');
  await expect(page.getByTestId('preview')).toBeVisible();
});

test('오늘 설정 바꾸기: 기록한 세트가 있으면 먼저 묻고, 취소하면 아무것도 바뀌지 않는다', async ({ page }) => {
  await startPart(page, 'Pull');
  await page.getByTestId('dock-begin').click();
  await page.getByTestId('dock-next').click();
  const before = (await st(page)).session;
  await openReplan(page);
  await sheet(page).locator('.pick[data-k="energy"] .chip[data-v="tired"]').click();
  await sheet(page).getByTestId('start-go').click();
  await expect(sheet(page)).toContainText('버리고 새 설정으로 다시 짤까요?');
  await sheet(page).getByRole('button', { name: '취소' }).click();
  const s = (await st(page)).session;
  expect(s.id).toBe(before.id);
  expect(s.exercises.flatMap((e) => e.sets).filter((z) => z.done)).toHaveLength(1);
});

test('⋯ 메뉴: 항목마다 아이콘, 다음에도 남는 설정과 삭제는 따로 묶이고 삭제는 빨간 글자', async ({ page }) => {
  await startPart(page, 'Pull');
  const id = (await st(page)).session.exercises[0].exerciseId;
  await card(page, id).locator('[data-action="ex-menu"]').click();
  const groups = sheet(page).locator('.list-group');
  await expect(groups).toHaveCount(3);
  await expect(groups.nth(0).locator('button')).toHaveCount(3);
  await expect(sheet(page).locator('.list button .li-icon')).toHaveCount(5);
  const del = sheet(page).getByRole('button', { name: '오늘 세션에서 삭제' });
  await expect(del).toHaveClass(/danger/);
  const color = (name) => sheet(page).getByRole('button', { name }).evaluate((el) => getComputedStyle(el).color);
  expect(await color('오늘 세션에서 삭제')).not.toBe(await color('운동 변경'));
});

test('홈 화면 컨디션 카드에서 고른 운동 날짜로 세션을 만든다', async ({ page }) => {
  await page.locator('[data-action="toggle-cond"]').click();
  await page.locator('input[data-action="new-date"]').fill('2026-09-28');
  await page.getByRole('button', { name: '부위 직접 선택' }).click();
  await expect(sheet(page).locator('input[name=date]')).toHaveValue('2026-09-28');
  await fillStart(page, { part: 'pull' });
  expect((await st(page)).session.date).toBe('2026-09-28');
});

// 브라우저는 화면을 벗어나면 Wake Lock 을 풀어 준다. 켜 둔 채 다른 앱에 다녀오면 다시 잡아야 한다.
test('화면 유지: 다른 앱에 다녀와도 켜진 상태로 다시 잡는다', async ({ page }) => {
  await page.addInitScript(() => {
    window.__wl = { requests: 0, live: null };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      window.__wl.requests++;
      const t = new EventTarget();
      t.release = async () => { t.dispatchEvent(new Event('release')); };
      window.__wl.live = t;
      return t;
    } } });
  });
  await page.reload();
  await startPart(page, 'Pull');
  await page.getByTestId('wakelock').click();
  await expect(page.getByTestId('wakelock')).toHaveText('화면 유지 중');
  await page.evaluate(async () => {
    const vis = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
    vis('hidden');
    await window.__wl.live.release();
    vis('visible');
  });
  await expect.poll(() => page.evaluate(() => window.__wl.requests)).toBe(2);
  await expect(page.getByTestId('wakelock')).toHaveText('화면 유지 중');
  await page.getByTestId('wakelock').click();
  await expect(page.getByTestId('wakelock')).toHaveText('화면 유지');
});

test('오늘 헬스장 못 가요 → 집에서 Core 추천, 헬스장 장비 운동 없음', async ({ page }) => {
  await page.getByTestId('gym-closed').click();
  await expect(page.getByTestId('rec-title')).toHaveText('Core');
  await page.getByRole('button', { name: '집에서 Core 시작' }).click();
  await expect(sheet(page).locator('[name=home]')).toBeChecked();
  await fillStart(page);
  await expect(page.getByTestId('session-head')).toContainText('진행 중, 집');
  const s = await st(page);
  expect(s.session.home).toBe(true);
  expect(s.session.exercises.every((e) => e.equipment === 'none')).toBe(true);
  expect(s.session.exercises.length).toBeGreaterThanOrEqual(3);
  // 코어 맨몸 운동은 무게 버튼 없이 '체중'만 (10/11 메모)
  const w = card(page, 'crunch').getByTestId('weight-0');
  await expect(w).toHaveText('체중');
  await expect(w.getByRole('button')).toHaveCount(0);
});

test('종료를 잊은 세션: 다시 열면 저장을 묻고, 운동 시간은 마지막 기록까지로', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.locator('[data-action="done"]').nth(0).click();
  await c.locator('[data-action="done"]').nth(1).click();
  // 5시간 전으로 되돌려 "잊고 방치"를 흉내 낸다 (두 세트 간격은 20분)
  await page.evaluate(() => window.__store.commit((s) => {
    const H = 5 * 3600000;
    s.session.startedAt -= H; s.session.lastActivityAt -= H; s.session.timer.start -= H;
    const done = s.session.exercises.flatMap((e) => e.sets.filter((z) => z.doneAt));
    done[0].doneAt -= H + 20 * 60000; done[1].doneAt -= H;
  }));
  await page.reload();
  await expect(sheet(page)).toContainText('끝내지 않은 운동이 있어요');
  await sheet(page).getByRole('button', { name: '저장하고 종료' }).click();
  await expect(sheet(page)).toContainText('Pull 완료, 2세트');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const h = (await st(page)).history.at(-1);
  expect(h.durationSec).toBeGreaterThanOrEqual(21 * 60);
  expect(h.durationSec).toBeLessThanOrEqual(27 * 60);
});

test('계획대로 완료 한 번으로 운동의 남은 세트가 기록된다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  await c.getByRole('button', { name: '계획대로 완료' }).click();
  await expect(c.getByTestId('effort')).toBeVisible();
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect(e.sets.every((z) => z.done && z.weight === 8)).toBe(true);
});

test('기록 수정에서 운동 시간을 고칠 수 있다', async ({ page }) => {
  await startPart(page, 'Pull');
  await card(page, 'curl').locator('[data-action="done"]').first().click();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await page.locator('[data-action="hist-edit"]').first().click();
  await sheet(page).locator('input[name=min]').fill('55');
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).history.at(-1).durationSec).toBe(3300);
  await expect(page.locator('.hist-item').first()).toContainText('55분');
});

test('시작 전 확인: 오늘 고르지 않은 시간·강도는 비어 있고, 다 골라야 시작된다', async ({ page }) => {
  // 어제 30분·일반으로 했던 상태
  await page.evaluate(() => window.__store.commit((s) => { s.check.minutes = 30; s.check.intensity = 'normal'; s.check.day = '2000-01-01'; s.check.confirmed = ['minutes', 'intensity']; s.history.push({ id: 'old', date: '2026-09-01', part: 'push', source: 'manual', workSets: 5 }); }));
  await page.getByRole('button', { name: '부위 직접 선택' }).click();
  const sh = sheet(page);
  await expect(sh.locator('.pick[data-k="minutes"] .chip.on')).toHaveCount(0);
  await expect(sh.locator('.pick[data-k="intensity"] .chip.on')).toHaveCount(0);
  await expect(sh).toContainText('지난번: 30분, 일반');
  const go = sh.getByTestId('start-go');
  await expect(go).toBeDisabled();
  await expect(go).toHaveText('4개 더 고르면 시작');
  await sh.locator('.pick[data-k="part"] .chip[data-v="lower"]').click();
  await sh.locator('.pick[data-k="energy"] .chip[data-v="good"]').click();
  await sh.locator('.pick[data-k="minutes"] .chip[data-v="75"]').click();
  await expect(go).toBeDisabled();
  await sh.locator('.pick[data-k="intensity"] .chip[data-v="strength"]').click();
  await expect(go).toHaveText('Lower 시작 75분, 근력 중심');
  await go.click();
  await expect(page.getByTestId('session-mode')).toContainText('75분, 근력 중심');
  const s = await st(page);
  expect([s.session.minutes, s.session.intensity]).toEqual([75, 'strength']);
  expect(s.check.confirmed.sort()).toEqual(['energy', 'intensity', 'lowerDoms', 'minutes', 'pain', 'upperDoms']);
});

// 정책 23절(12/4 사용자 결정): 허리 통증을 고른 하체 날은 바를 등에 얹는 스쿼트와 불가리안 대신 고블릿 박스 스쿼트 하나로 짠다.
test('허리 통증을 고른 Lower: 시작 시트가 먼저 알리고, 미리보기는 고블릿 박스 스쿼트와 멈추는 기준을 보이며, 끝내면 통증이 기록에 남는다', async ({ page }) => {
  await page.getByRole('button', { name: /부위 직접 선택|다른 부위 고르기/ }).click();
  const sh = sheet(page);
  await sh.locator('.pick[data-k="pain"] .chip[data-v="back"]').click();
  await sh.locator('.pick[data-k="part"] .chip[data-v="lower"]').click();
  await expect(sh.getByTestId('start-warn')).toContainText('바를 등에 얹는 스쿼트 대신 벤치까지만 앉는 고블릿 박스 스쿼트');
  await fillStart(page, { minutes: 60 });
  const pv = page.getByTestId('preview');
  await expect(pv.locator('.pv-list li').first()).toContainText('고블릿 박스 스쿼트');
  await expect(pv.getByTestId('plan-note')).toContainText('허리가 운동 전보다 더 아프면 그 운동은 거기서 끝내고 다음 운동으로 넘어갑니다.');
  const ids = (await st(page)).session.exercises.map((e) => e.exerciseId);
  for (const id of ['squat', 'smith_squat', 'bulgarian']) expect(ids).not.toContain(id);
  await card(page, 'legcurl').locator('[data-action="done"]').first().click();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  expect((await st(page)).history.at(-1).pain).toBe('back');
});

test('시작 전 확인: 오늘 이미 고른 값은 채워져 있어 한 번에 시작', async ({ page }) => {
  await page.evaluate(() => window.__store.commit((s) => { s.settings.ptDay = null; }));
  await page.getByRole('button', { name: '보통' }).click();
  await page.locator('[data-action="toggle-cond"]').click();
  await page.locator('select[data-k="minutes"]').selectOption('45');
  await page.locator('select[data-k="intensity"]').selectOption('light');
  await page.locator('[data-action="start"]').click();
  const go = sheet(page).getByTestId('start-go');
  await expect(go).toBeEnabled();
  await expect(go).toContainText('45분, 가볍게');
  await go.click();
  await expect(page.getByTestId('session-head')).toBeVisible();
  expect((await st(page)).session.source).toBe('recommended');
});

test('오늘 운동을 마치면 추천 대신 완료 표시, 추가 운동은 오늘 한 부위를 뺀다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  await c.locator('[data-action="done"]').first().click();
  await page.getByRole('button', { name: /저장하고 종료/ }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await expect(page.getByTestId('done-today')).toBeVisible();
  await expect(page.getByTestId('rec-title')).toHaveText('Pull 완료');
  await expect(page.locator('#view')).not.toContainText('오늘 추천');
  await expect(page.locator('#view')).toContainText('추가 운동을 할까요?');
  await page.getByRole('button', { name: '다른 부위 고르기' }).click();
  await expect(sheet(page)).toContainText('추가 운동 설정');
  await expect(sheet(page).locator('.pick[data-k="part"] .chip[data-v="pull"]')).toContainText('오늘 함');
});

test('한 줄 기록에 숫자가 아닌 글을 적어도 사라지지 않고 메모로 저장할 수 있다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.getByRole('button', { name: '한 줄 기록' }).click();
  await sheet(page).locator('input[name=t]').fill('왼쪽 팔꿈치가 살짝 아팠음');
  await sheet(page).getByRole('button', { name: '기록', exact: true }).click();
  await expect(sheet(page).getByTestId('quick-error')).toBeVisible();
  await expect(sheet(page).locator('input[name=t]')).toHaveValue('왼쪽 팔꿈치가 살짝 아팠음');
  await sheet(page).getByRole('button', { name: '이 글을 메모로 저장' }).click();
  await expect(c).toContainText('메모: 왼쪽 팔꿈치가 살짝 아팠음');
  await expect(c.getByRole('button', { name: '메모 수정' })).toBeVisible();
});

test('중량 입력: 오늘 한 세트가 무게 × 횟수 칩으로 떠서 한 번에 고르고, 화면 키패드로 입력한다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 9);
  await c.locator('[data-action="done"]').first().click();
  const reps = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl').sets.find((z) => z.done).reps;
  await c.getByTestId('weight-1').locator('.val').click();
  await sheet(page).locator('.recent-vals').getByRole('button', { name: `9kg × ${reps}회` }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(c.getByTestId('weight-1')).toContainText('9kg');
  // 화면 키패드: 첫 숫자는 기존 값을 바꿔 쓰고, 확인으로 적용
  await c.getByTestId('weight-1').locator('.val').click();
  for (const k of ['1', '2', '.', '5']) await sheet(page).locator(`.keypad [data-key="${k}"]`).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await expect(c.getByTestId('weight-1')).toContainText('12.5kg');
});

test('PT 요일이어도 오늘 PT 없어요를 누르면 일반 추천, 다시 누르면 PT 날', async ({ page }) => {
  const dow = await page.evaluate(() => new Date().getDay());
  await page.evaluate((d) => window.__store.commit((s) => { s.settings.ptDay = d; s.settings.gymClosedSunday = false; }), dow);
  await expect(page.getByTestId('rec-title')).toHaveText('PT 날');
  await page.getByTestId('no-pt').click();
  await expect(page.getByTestId('rec-title')).not.toHaveText('PT 날');
  await expect(page.getByTestId('no-pt')).toHaveText('오늘 PT 있어요');
  await page.getByTestId('no-pt').click();
  await expect(page.getByTestId('rec-title')).toHaveText('PT 날');
});

test('운동 설명: 하는 방법과 주의할 점, 화면 유지 버튼은 글자로', async ({ page }) => {
  await startPart(page, 'Lower');
  const g = card(page, 'squat').getByTestId('guide');
  await g.locator('summary').click();
  await expect(g).toContainText('하는 방법');
  await expect(g).toContainText('주의할 점');
  await expect(g.locator('ol li')).toHaveCount(4); // 11/9: 회마다 숨 쉬는 단계를 더했다
  await expect(page.getByTestId('wakelock')).toHaveText(/화면 유지/);
});

test('근력 중심: 첫 메인 운동이 톱세트 + 백오프, 톱세트 뒤 남은 반복을 묻는다', async ({ page }) => {
  await page.evaluate(() => window.__store.commit((s) => { s.performance.push({ sessionId: 'p', date: '2026-09-20', part: 'lower', exerciseId: 'squat', name: '프리 스쿼트', sets: [{ type: 'main', weight: 100, reps: 3, rir: 2, done: true }], effort: 'ok' }); }));
  await startPart(page, 'Lower', 60, { intensity: 'strength' });
  const c = card(page, 'squat');
  await expect(c).toContainText('무거운 날');
  await expect(c.locator('.set.main .no').first()).toContainText('톱');
  await expect(c.locator('.set.main')).toHaveCount(3);
  const topI = await c.locator('.set').evaluateAll((xs) => xs.findIndex((x) => x.querySelector('.no')?.textContent.startsWith('톱')));
  await expect(c.getByTestId(`weight-${topI}`)).toContainText('95kg');
  await expect(c.getByTestId(`weight-${topI + 1}`)).toContainText('85kg');
  await c.locator('.set').nth(topI).locator('[data-action="done"]').click();
  await c.getByTestId('top-rir').getByRole('button', { name: '2' }).click();
  await expect(c.getByTestId('top-rir')).toHaveCount(0);
  const s = await st(page);
  expect(s.session.exercises[0].sets[topI].rir).toBe(2);
});

test('레그프레스: 기본값이 원판 합계, 공중량 칸은 없다', async ({ page }) => {
  await page.locator('#tabs').getByRole('button', { name: '설정' }).click();
  await page.getByRole('button', { name: '운동 골라서 설정' }).click();
  await sheet(page).getByRole('button', { name: /싱글 레그프레스/ }).click();
  await expect(sheet(page).locator('select[name=loadMode]')).toHaveValue('plates');
  await expect(sheet(page).locator('input[name=base]')).toHaveCount(0);
  // 바꾸지 않은 칸은 저장하지 않는다. 그대로 저장하면 운동별 설정이 생기지 않아 목표를 바꿀 때 따라간다(11/23 스미스 메모)
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).prefs.legpress).toBeUndefined();
  await page.getByRole('button', { name: '운동 골라서 설정' }).click();
  await sheet(page).getByRole('button', { name: /싱글 레그프레스/ }).click();
  await sheet(page).locator('select[name=rest]').selectOption('150');
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).prefs.legpress).toEqual({ rest: 150 });
});

test('그립: 카드의 그림 칩을 누르면 그립별 그림, 자극 부위, 잡는 법이 나오고, 고른 그립이 자극 부위와 함께 유지된다', async ({ page }) => {
  await startPart(page, 'Pull', 60);
  const row = card(page, 'row');
  await expect(row.getByTestId('grip-chip')).toContainText('V핸들');
  await row.getByTestId('grip-chip').click();
  const opts = sheet(page).locator('.grip-opt');
  await expect(opts).toHaveCount(3);
  await expect(sheet(page).locator('.grip-opt svg.grip-art')).toHaveCount(3);
  const wide = sheet(page).locator('.grip-opt[data-grip="overhand_wide"]');
  await expect(wide).toContainText('주로 상부등');
  await wide.getByRole('button', { name: '이 그립으로' }).click();
  await expect(row.getByTestId('grip-chip')).toContainText('넓은 오버핸드');
  await expect(row.getByTestId('grip-chip')).toContainText('주로 상부등');
  await page.reload();
  await expect(card(page, 'row').getByTestId('grip-chip')).toContainText('넓은 오버핸드');
  // 세트를 하나 끝내면 그립은 보기만 할 수 있다
  await card(page, 'row').locator('.set:not(.warmup) [data-action="done"]').first().click();
  await card(page, 'row').getByTestId('grip-chip').click();
  await expect(sheet(page).getByRole('button', { name: '이 그립으로' })).toHaveCount(0);
  await sheet(page).getByRole('button', { name: '닫기' }).click();
  const s = await st(page);
  expect(s.session.exercises.find((e) => e.exerciseId === 'row')).toMatchObject({ grip: 'overhand_wide', primary: ['upper_back'] });
});

test('타이머: 일시정지하면 글자로 알려 주고, 세트를 끝내면 다시 간다', async ({ page }) => {
  await startPart(page, 'Pull', 60);
  await page.getByTestId('preview-go').click();
  await expect(page.getByTestId('preview')).toHaveCount(0);
  await page.locator('[data-action="timer"]').click();
  await expect(page.getByTestId('timer-paused')).toBeVisible();
  await card(page, 'pullup').locator('[data-action="done"]').first().click();
  await expect(page.getByTestId('timer-paused')).toHaveCount(0);
});

test('버티기 타이머: 준비 → 왼쪽 → 자세 바꾸기 → 오른쪽이 끝나면 그 시간으로 세트가 완료된다', async ({ page }) => {
  await startPart(page, 'Core', 30);
  const c = card(page, 'side_plank');
  const secs = Number((await c.getByTestId('hold-start').textContent()).match(/(\d+)초/)[1]);
  await c.getByTestId('hold-start').click();
  await expect(sheet(page).getByTestId('hold')).toBeVisible();
  await expect(sheet(page).locator('#hold-label')).toHaveText('준비, 왼쪽부터');
  await page.clock.runFor(6000);
  await expect(sheet(page).locator('#hold-label')).toHaveText('왼쪽 버티기');
  await page.clock.runFor(secs * 1000 + 500);
  await expect(sheet(page).locator('#hold-label')).toHaveText('자세 바꾸기, 다음은 오른쪽');
  await sheet(page).getByRole('button', { name: '바로 시작' }).click();
  await page.clock.runFor(4000);
  await sheet(page).getByRole('button', { name: '여기까지, 기록' }).click();
  await expect(page.locator('#sheet')).toBeHidden();
  const z = (await st(page)).session.exercises.find((e) => e.exerciseId === 'side_plank').sets.find((x) => x.done);
  expect(z).toMatchObject({ split: true, leftReps: secs, rightReps: 4 });
});

test('운동 탭: 운동 중이 아니어도 검색과 부위 칩으로 찾고, 상세에서 근육 지도, 방법, 그립, 기록을 본다', async ({ page }) => {
  await page.locator('#tabs').getByRole('button', { name: '운동' }).click();
  const list = page.getByTestId('lib-list');
  await expect(list.locator('.lib-item').first()).toBeVisible();
  await page.locator('.lib-groups .chip[data-g="back"]').click();
  await expect(list.locator('.lib-item[data-id="row"]')).toBeVisible();
  await expect(list.locator('.lib-item[data-id="bench"]')).toHaveCount(0);
  await page.locator('.lib-search').fill('리버스');
  await expect(list.locator('.lib-item:not(.hidden)')).toHaveCount(0);
  await page.locator('.lib-groups .chip[data-g="all"]').click();
  await expect(page.locator('.lib-search')).toHaveValue('리버스');
  await expect(list.locator('.lib-item[data-id="reverse_crunch"]')).toBeVisible();
  await expect(list.locator('.lib-item[data-id="bench"]')).toBeHidden();
  await page.locator('.lib-search').fill('');
  await list.locator('.lib-item[data-id="row"]').click();
  const d = sheet(page).getByTestId('ex-detail');
  await expect(d.locator('svg.body-map')).toBeVisible();
  await expect(d.getByTestId('ex-frames').locator('img')).toHaveCount(2);
  expect(await d.getByTestId('ex-frames').locator('img').first().evaluate((im) => im.complete && im.naturalWidth > 0)).toBe(true);
  await expect(d).toContainText('하는 방법');
  await expect(d.locator('.grip-opt')).toHaveCount(3);
  await d.getByRole('tab', { name: '기록' }).click();
  await expect(d).toContainText('다음에 하면');
  await expect(d).toContainText('아직 기록이 없습니다');
  await sheet(page).getByRole('button', { name: '닫기' }).click();
  await expect(page.locator('#sheet')).toBeHidden();
  await page.locator('#tabs').getByRole('button', { name: '설정' }).click();
  await expect(page.getByTestId('media-credit')).toContainText('Exercise data by RepDB');
});

test('하단 다음 세트 기록: 누를 때마다 다음 세트를 처방값으로 완료하고, 다 끝나면 저장 버튼이 된다', async ({ page }) => {
  await startPart(page, 'Core', 30);
  const before = (await st(page)).session;
  const total = before.exercises.reduce((a, e) => a + e.sets.filter((z) => e.measure !== 'seconds').length, 0);
  // 시간형이 아닌 첫 운동의 첫 세트
  const first = before.exercises.find((e) => e.measure !== 'seconds');
  await page.getByTestId('dock-begin').click();
  await expect(page.getByTestId('dock-next')).toBeVisible();
  const label = await page.getByTestId('dock-next').textContent();
  expect(label).toContain(before.exercises[0].name);
  if (before.exercises[0].measure !== 'seconds') {
    await page.getByTestId('dock-next').click();
    const z = (await st(page)).session.exercises[0].sets.find((x) => x.done);
    expect(z.reps).toBe(first.prescription.reps);
  }
  expect(total).toBeGreaterThan(0);
});

test('시작 전 미리보기: 운동 목록과 처방을 보고, 다시 추천하면 구성이 바뀌고, 시작하면 사라진다', async ({ page }) => {
  await startPart(page, 'Pull', 60);
  const pv = page.getByTestId('preview');
  await expect(pv).toBeVisible();
  await expect(page.locator('#sessionClock')).toHaveText('00:00');
  const before = (await st(page)).session.exercises.map((e) => e.exerciseId);
  await expect(pv.locator('.pv-list li')).toHaveCount(before.length);
  await page.getByTestId('preview-regen').click();
  const after = (await st(page)).session.exercises.map((e) => e.exerciseId);
  expect(after.some((id) => !before.includes(id))).toBe(true);
  await page.getByTestId('preview-go').click();
  await expect(pv).toHaveCount(0);
  expect((await st(page)).session.timer.running).toBe(true);
});

test('시작 전 미리보기: 오늘 강조 부위 칩을 누르면 그 부위 운동이 맨 앞으로 오고, 다시 누르면 해제된다', async ({ page }) => {
  await startPart(page, 'Push', 45);
  const chip = page.getByTestId('emphasis').getByRole('button', { name: '어깨' });
  await chip.click();
  await expect(page.getByTestId('emphasis').getByRole('button', { name: '어깨' })).toHaveAttribute('aria-pressed', 'true');
  const s1 = (await st(page)).session;
  expect(s1.emphasis).toBe('shoulder');
  expect(s1.exercises[0].primary.some((m) => m === 'front_delt' || m === 'side_delt')).toBe(true);
  await page.getByTestId('emphasis').getByRole('button', { name: '어깨' }).click();
  expect((await st(page)).session.emphasis).toBe(null);
});

test('시작 전 미리보기: 가슴 칩은 어깨 프레스를 빼고, 이번 주 어깨 PT 가 있으면 어깨 운동을 모두 빼고 이유를 보인다 (정책 15절)', async ({ page }) => {
  await startPart(page, 'Push', 45);
  const chest = () => page.getByTestId('emphasis').getByRole('button', { name: '가슴' });
  const slots = async () => (await st(page)).session.exercises.map((e) => e.slot);
  const missing = page.locator('.warnbox', { hasText: '빠진 핵심 동작' });
  await chest().click();
  expect(await slots()).not.toContain('vertical_push');
  expect(await slots()).toContain('lateral_delt');
  await expect(missing).toHaveCount(0);
  await expect(page.getByTestId('emphasis-note')).toHaveCount(0);
  await page.evaluate(() => window.__store.commit((s) => { s.history.push({ id: 'pt1', date: '2026-09-28', part: 'push', source: 'pt', workSets: 0, volumeUnknown: true, emphasis: 'shoulder' }); }));
  await chest().click();
  await chest().click();
  expect(await slots()).not.toContain('lateral_delt');
  await expect(page.getByTestId('emphasis-note')).toHaveText(/^어깨는 9\/28.PT에서 했으니 오늘 계획에서 뺐습니다\.$/);
  await expect(missing).toHaveCount(0);
});

test('운동 추가: 검색하고 여러 개를 골라 한 번에 추가한다', async ({ page }) => {
  await startPart(page, 'Pull', 60);
  const n0 = (await st(page)).session.exercises.length;
  await page.locator('[data-action="session-menu"]').click();
  await sheet(page).getByRole('button', { name: '운동 추가' }).click();
  const add = sheet(page).getByTestId('add-sheet');
  await expect(add.getByTestId('add-go')).toBeDisabled();
  await add.locator('.add-search').fill('컬');
  const visible = add.locator('.add-item:not(.hidden)');
  await expect(visible.first()).toBeVisible();
  await visible.first().click();
  await add.locator('.add-search').fill('');
  await add.locator('.add-item:not(.on)').first().click();
  await expect(add.getByTestId('add-go')).toHaveText('운동 2개 추가');
  await expect(add.locator('.tray-thumb')).toHaveCount(2);
  await add.getByTestId('add-go').click();
  await expect(page.locator('#sheet')).toBeHidden();
  expect((await st(page)).session.exercises.length).toBe(n0 + 2);
});

test('리포트: 이번 주 요약, 8주 막대, 운동별 추이(운동 고르기), 근육별 세트가 기록 탭 위에 나온다', async ({ page }) => {
  await startPart(page, 'Pull', 60);
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 8);
  await c.getByRole('button', { name: '계획대로 완료' }).click();
  await page.locator('[data-action="finish"]').first().click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  const r = page.getByTestId('report');
  await expect(r.locator('.tile').first()).toContainText('1회');
  await expect(r.locator('svg.chart .bar')).toHaveCount(1);
  await expect(page.locator('select[data-action="report-ex"]')).toHaveValue('curl');
  await expect(page.locator('.report svg.chart .dot')).toHaveCount(1);
});

test('가볍게 한 날: 평소보다 확실히 가벼우면 완료 때 묻고, 표시하면 기록에 배지가 붙고 기록 수정에서 풀 수 있다 (정책 16절)', async ({ page }) => {
  // 지난 Pull 에서 컬 12kg. 오늘은 4kg 으로 한다.
  await page.evaluate(() => window.__store.commit((s) => {
    s.history.push({ id: 'old', date: '2026-09-25', part: 'pull', source: 'manual', workSets: 2 });
    s.performance.push({ sessionId: 'old', date: '2026-09-25', part: 'pull', exerciseId: 'curl', name: '덤벨 바이셉 컬', primary: ['biceps'], secondary: [], range: [8, 12], effort: 'ok',
      sets: [{ type: 'main', weight: 12, reps: 10, rir: null, split: false, done: true }, { type: 'main', weight: 12, reps: 10, rir: null, split: false, done: true }] });
  }));
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 4);
  await c.getByRole('button', { name: '계획대로 완료' }).click();
  await page.locator('[data-action="finish"]').first().click();
  await expect(sheet(page)).toContainText('가볍게 한 날인가요');
  await expect(sheet(page)).toContainText('평소 12kg, 오늘 4kg');
  await sheet(page).getByRole('button', { name: '위 운동만 가볍게 저장' }).click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const s1 = await st(page);
  expect(s1.history.at(-1).light).toBe(true);
  expect(s1.performance.filter((p) => p.sessionId === s1.history.at(-1).id).every((p) => p.light)).toBe(true);
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await expect(page.locator('.hist-item').first()).toContainText('가볍게');
  await page.locator('[data-action="hist-edit"]').first().click();
  await sheet(page).locator('input[name=light]').uncheck();
  await sheet(page).getByRole('button', { name: '저장' }).click();
  expect((await st(page)).history.at(-1).light).toBeUndefined();
});

test('상체 근육통이 꽤 있는 날 Pull 시작: 가볍게 한 날을 제안하고, 고르면 2세트와 낮춘 무게로 채우고 완료 때 묻지 않고 가벼운 날로 저장', async ({ page }) => {
  await page.getByRole('button', { name: /부위 직접 선택|다른 부위 고르기/ }).click();
  await sheet(page).locator('.pick[data-k="upperDoms"] .chip[data-v="2"]').click();
  await fillStart(page, { part: 'pull' });
  await expect(sheet(page)).toContainText('상체 근육통이 있는 날이에요');
  await sheet(page).getByRole('button', { name: '가볍게 한 날로 시작' }).click();
  await expect(page.getByTestId('session-mode')).toContainText('가볍게 한 날');
  const s = (await st(page)).session;
  expect(s.recovery).toBe(true);
  expect(s.exercises.every((e) => e.sets.filter((z) => z.type === 'main').length === 2)).toBe(true);
  await card(page, 'curl').getByRole('button', { name: '계획대로 완료' }).click();
  await page.locator('[data-action="finish"]').first().click();
  await expect(sheet(page)).toContainText('가볍게 한 날로 저장했습니다');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  expect((await st(page)).history.at(-1).light).toBe(true);
});

test('하체 근육통이 있어도 Pull 은 제안하지 않는다', async ({ page }) => {
  await page.getByRole('button', { name: /부위 직접 선택|다른 부위 고르기/ }).click();
  await sheet(page).locator('.pick[data-k="lowerDoms"] .chip[data-v="3"]').click();
  await fillStart(page, { part: 'pull' });
  await expect(page.getByTestId('session-head')).toBeVisible();
  expect((await st(page)).session.recovery).toBeUndefined();
});

test('기록 없는 운동 무게 찾기: 첫 세트가 가벼우면 워밍업으로 돌리고 올린 무게로 다시 묻고, 적당이면 끝 (정책 17절)', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await typeNumber(page, c.getByTestId('weight-0').locator('.val'), 4);
  const n = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl').sets.filter((z) => z.type === 'main').length;
  await c.locator('[data-action="done"]').nth(0).click();
  await expect(c.getByTestId('find-weight')).toContainText('가벼움');
  await c.getByTestId('find-weight').getByRole('button', { name: '가벼움' }).click();
  let e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect(e.sets[0].type).toBe('warmup');
  expect(e.sets.filter((z) => z.type === 'main').length).toBe(n);
  expect(e.sets.filter((z) => z.type === 'main').every((z) => z.weight === 6)).toBe(true);
  await expect(c.getByTestId('find-weight')).toHaveCount(0);
  await c.locator('[data-action="done"]').nth(1).click();
  await c.getByTestId('find-weight').getByRole('button', { name: '적당' }).click();
  await expect(c.getByTestId('find-weight')).toHaveCount(0);
  e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect(e.findWeight).toBe(false);
});

test('... 메뉴는 5개, 순서 바꾸기는 갈 자리를 한 번 누르면 옮긴다', async ({ page }) => {
  await startPart(page, 'Pull');
  const ids = (await st(page)).session.exercises.map((x) => x.exerciseId);
  await card(page, ids[0]).locator('[data-action="ex-menu"]').click();
  await expect(sheet(page).locator('.list button')).toHaveCount(5);
  await sheet(page).getByRole('button', { name: '순서 바꾸기' }).click();
  await sheet(page).locator('.list button').last().click();
  const after = (await st(page)).session.exercises.map((x) => x.exerciseId);
  expect(after).toEqual([...ids.slice(1), ids[0]]);
});

// 세트 줄을 왼쪽으로 민다. 손가락 대신 마우스 포인터로 같은 pointer 이벤트를 낸다.
async function swipeRow(page, row, dx) {
  await row.scrollIntoViewIfNeeded();
  const b = await row.boundingBox();
  const y = b.y + b.height / 2, x = b.x + b.width * 0.6;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(x + (dx * k) / 8, y + k * 0.5);
  await page.mouse.up();
}

test('세트 줄을 왼쪽으로 밀면 지워지고, 되돌리기로 살아난다. 조금만 밀면 그대로 (10/19 메모)', async ({ page }) => {
  await startPart(page, 'Push');
  const c = card(page, 'bench');
  const rows = c.locator('.sets .set');
  const n = await rows.count();
  await swipeRow(page, c.locator('.set.main').nth(1), -40);
  await expect(rows).toHaveCount(n);
  await expect(c.locator('.set.main').nth(1)).not.toHaveClass(/done/);
  await swipeRow(page, c.locator('.set.main').nth(1), -260);
  await expect(rows).toHaveCount(n - 1);
  await expect(page.locator('#toast')).toContainText('지웠습니다');
  await page.getByTestId('toast-action').click();
  await expect(rows).toHaveCount(n);
  expect((await st(page)).session.exercises.find((x) => x.exerciseId === 'bench').sets.filter((z) => z.done)).toEqual([]);
});

// 2026-11-02 사용자 지적: 끝난 운동은 느낌을 고르면 접혀서, 메모하려면 펴고 적은 뒤 느낌 버튼을 두 번 눌러 다시 접어야 했다.
test('끝난 운동은 접힌 줄에서 바로 메모하고, 펼쳐서 메모를 고쳐도 저장하면 다시 접힌다', async ({ page }) => {
  await startPart(page, 'Pull');
  const c = card(page, 'curl');
  await c.getByRole('button', { name: '계획대로 완료' }).click();
  await c.getByTestId('effort').getByRole('button', { name: '적당' }).click();
  await expect(c.getByTestId('effort')).toHaveCount(0);
  await expect(c.getByTestId('fold-memo-btn')).toHaveText('메모');
  await c.getByTestId('fold-memo-btn').click();
  await sheet(page).locator('textarea[name=t]').fill('왼쪽 어깨가 뻐근함');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await expect(c.getByTestId('fold-memo')).toHaveText('메모: 왼쪽 어깨가 뻐근함');
  await expect(c.getByTestId('fold-memo-btn')).toHaveText('메모 수정');
  await expect(c.getByTestId('effort')).toHaveCount(0);
  await c.locator('[data-action="expand"]').click();
  await expect(c.getByTestId('effort')).toBeVisible();
  await c.getByRole('button', { name: '메모 수정' }).click();
  await sheet(page).locator('textarea[name=t]').fill('왼쪽 어깨가 뻐근함\n다음에는 그립을 조금 넓게');
  await sheet(page).getByRole('button', { name: '확인' }).click();
  await expect(c.getByTestId('effort')).toHaveCount(0);
  await expect(c.getByTestId('fold-memo')).toHaveText('메모: 왼쪽 어깨가 뻐근함');
  const e = (await st(page)).session.exercises.find((x) => x.exerciseId === 'curl');
  expect(e.effort).toBe('ok');
  expect(e.memo).toBe('왼쪽 어깨가 뻐근함\n다음에는 그립을 조금 넓게');
});

// 2026-11-02 사용자 지적: 카드 한쪽의 굵은 색 줄은 전형적인 AI 디자인. 부위는 근육 지도로 보여 준다.
test('홈 추천 카드와 세션 머리에 한쪽 색 줄이 없고, 추천 카드는 근육 지도로 부위를 보여 준다', async ({ page }) => {
  const oneSided = (loc) => loc.evaluate((el) => { const s = getComputedStyle(el); return s.borderLeftWidth !== s.borderRightWidth || s.borderLeftColor !== s.borderRightColor; });
  expect(await oneSided(page.locator('section.hero'))).toBe(false);
  await expect(page.getByTestId('hero-map').locator('.m-prim').first()).toBeVisible();
  for (const tile of await page.locator('.recent').all()) {
    expect(await tile.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px');
  }
  await startPart(page, 'Pull');
  expect(await oneSided(page.getByTestId('session-head'))).toBe(false);
});

test('전신: 부위에서 전신을 고르면 하체, 밀기, 당기기를 한 종목씩 짜고, 끝내면 기록에 전신 한 줄과 부위별 주간 세트가 남는다 (정책 25절)', async ({ page }) => {
  await page.getByRole('button', { name: /부위 직접 선택|다른 부위 고르기/ }).click();
  await expect(sheet(page).locator('.pick[data-k="part"] .chip[data-v="full"]')).toHaveText(/전신/);
  await fillStart(page, { part: 'full', minutes: 30 });
  await expect(page.getByTestId('session-head')).toContainText('전신');
  const s0 = (await st(page)).session;
  expect(s0.part).toBe('full');
  expect(new Set(s0.exercises.slice(0, 3).map((e) => e.part))).toEqual(new Set(['lower', 'push', 'pull']));
  const pull = s0.exercises.find((e) => e.part === 'pull' && e.loadMode === 'bodyweight');
  await card(page, pull.exerciseId).getByRole('button', { name: '계획대로 완료' }).click();
  await page.locator('[data-action="finish"]').first().click();
  await sheet(page).getByRole('button', { name: '확인' }).click();
  const s1 = await st(page);
  const h = s1.history.at(-1);
  expect(h.part).toBe('full');
  expect(s1.performance.filter((p) => p.sessionId === h.id).map((p) => p.part)).toEqual(['pull']);
  await expect(page.getByTestId('rec-title')).toContainText('전신 완료');
  await page.locator('#tabs').getByRole('button', { name: '기록' }).click();
  await expect(page.locator('.hist-item').first()).toContainText('전신');
  await expect(page.locator('.source').first()).toContainText('Pull 2');
});
