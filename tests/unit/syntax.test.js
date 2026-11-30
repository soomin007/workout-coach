// 브라우저에서만 도는 파일(main.js 와 ui/*)도 문법 오류가 있으면 앱 전체가 뜨지 않는다. E2E 전에 여기서 잡는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../app/', import.meta.url));
const files = ['sw.js', ...['js', 'js/core', 'js/ui'].flatMap((d) => readdirSync(root + d).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`))];

test('app 의 모든 JS 파일이 문법 검사를 통과한다', () => {
  for (const f of files) {
    try { execFileSync(process.execPath, ['--check', root + f], { stdio: 'pipe' }); }
    catch (e) { assert.fail(`${f}: ${String(e.stderr).split('\n').slice(0, 5).join(' ')}`); }
  }
});

// known-issues 42: 도구 인자에 적은 이스케이프가 보이지 않는 실제 U+00A0 문자로 들어간다(11/9, 11/30 두 번).
// 소스에는 이스케이프 글자로만 둔다. 실제 문자는 주석에서 빈칸처럼 보이고 grep 으로도 세기 어렵다.
test('app 과 tests 의 JS 파일에 보이지 않는 U+00A0 문자가 없다', () => {
  const NB = String.fromCharCode(0xa0);
  const testRoot = fileURLToPath(new URL('../', import.meta.url));
  const tests = ['unit', 'e2e'].flatMap((d) => readdirSync(testRoot + d).filter((f) => f.endsWith('.js')).map((f) => `${testRoot}${d}/${f}`));
  const bad = [...files.map((f) => root + f), ...tests].filter((p) => readFileSync(p, 'utf8').includes(NB));
  assert.deepEqual(bad, []);
});
