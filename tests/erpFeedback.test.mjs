import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const source = path => readFileSync(join(src, path), 'utf8');

test('창 알림은 공통 경로를 사용하고 기본 확인창과 독립 Snackbar를 만들지 않는다', () => {
  const files = readdirSync(src, {recursive:true}).filter(path => /\.[jt]sx?$/.test(path));
  const bypass = /\b(?:window|popup|editorWindow|defaultView|owner)\.(?:confirm|alert|prompt)\s*\(|<Snackbar\b/;
  assert.deepEqual(files.filter(path => bypass.test(source(path))), []);
});

test('이전 출력일보 업로드 성공은 본문과 토스트에 중복 표시하지 않는다', () => {
  const code = source('page/HistoricalDailyReportUpload.jsx');
  assert.equal(code.match(/\bnotify\(/g)?.length, 1);
  assert.doesNotMatch(code, /\bsuccessMessage\b/);
});

test('선택 반영 결과와 노임 마감 오류에는 직접 확인하는 경로를 유지한다', () => {
  assert.match(source('page/ProgressInput.jsx'), /반영 결과 닫기/);
  assert.match(source('components/WorkbookSaveProgress.jsx'), /role="alert"/);
  assert.match(source('components/WorkbookMonthClose.jsx'), /progress.detail/);
});
