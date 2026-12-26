import test from 'node:test';
import assert from 'node:assert/strict';
import { anchoredListLayout, listMaxWidth } from '../src/utils/anchoredList.js';

const viewport = { width: 850, height: 604 };
const anchor = { left: 61.4, right: 558.2, top: 96, bottom: 132 };

test('90% 배율에서도 입력칸의 실제 가로 시작점과 너비를 유지한다', () => {
  const width = 552 * 0.9;
  const result = anchoredListLayout({ viewport, anchor, width, height: 255, gap: 0 });
  assert.equal(result.left, anchor.left);
  assert.equal(result.left + width, anchor.right);
  assert.equal(result.top, anchor.bottom);
  assert.equal(result.up, false);
});

test('하단에서 위로 열 때 입력칸 윗선과 오른쪽 기준을 지킨다', () => {
  const atEnd = { left: 700, right: 841, top: 524, bottom: 560 };
  const result = anchoredListLayout({ viewport, anchor: atEnd, width: 242, height: 430 });
  assert.equal(result.up, true);
  assert.equal(result.left + 242, atEnd.right);
  assert.equal(result.top, atEnd.top - 4);
  assert.equal(result.maxHeight, 516);
});

test('배율 목록은 90%와 100% 모두 상단바 아래에서 버튼 중앙에 맞는다', () => {
  const button = { left: 532, right: 562, top: 0, bottom: 54 };
  for (const scale of [0.9, 1]) {
    const width = 132 * scale;
    const result = anchoredListLayout({
      viewport, anchor: button, align: 'center', width, height: 84 * scale,
    });
    assert.equal(result.left + width / 2, (button.left + button.right) / 2);
    assert.equal(result.top, button.bottom + 4);
    assert.equal(result.up, false);
  }
});

test('왼쪽 공간이 부족하면 오른쪽 정렬 메뉴도 기준 버튼에서 오른쪽으로 펼친다', () => {
  const result = anchoredListLayout({ viewport, anchor: { ...anchor, right: 115 },
    align: 'right', width: 185, height: 210 });
  assert.equal(result.left, anchor.left);
});

test('긴 목록은 더 넓은 방향으로 열고 화면 안에서만 스크롤한다', () => {
  const atCenter = { left: 360, right: 425, top: 266, bottom: 304 };
  const width = listMaxWidth(atCenter, viewport.width, true);
  assert.equal(width, 486);
  const result = anchoredListLayout({ viewport, anchor: atCenter, width, height: 900 });
  assert.equal(result.left, atCenter.left);
  assert.equal(result.up, false);
  assert.equal(result.top + result.maxHeight, viewport.height - 4);
});

test('달력은 화면 가운데에서 중앙 정렬하고 좁은 화면 양끝에서 잘리지 않는다', () => {
  const calendar = { viewport, anchor, align: 'center', width: 280, height: 270 };
  assert.equal(anchoredListLayout(calendar).left, (anchor.left + anchor.right - 280) / 2);
  const width = listMaxWidth(anchor, viewport.width, false);
  const result = anchoredListLayout({ ...calendar, width });
  assert.equal(result.left, 4);
  assert.equal(result.left + width, viewport.width - 4);
});
