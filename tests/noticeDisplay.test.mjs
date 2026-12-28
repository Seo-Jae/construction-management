import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTICE_TARGETS, noticeTargetsFor } from '../src/utils/noticeDisplay.js';

test('로그인과 Dashboard가 각 화면 전용 공지와 공통 공지만 표시한다', () => {
  const targets = Object.keys(NOTICE_TARGETS);
  for (const screen of ['login', 'dashboard']) {
    assert.deepEqual(targets.filter(key => noticeTargetsFor(screen).includes(key)), [screen, 'both']);
  }
  assert.throws(() => noticeTargetsFor('unknown'));
});
