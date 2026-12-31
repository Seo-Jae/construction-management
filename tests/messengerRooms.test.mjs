import test from 'node:test';
import assert from 'node:assert/strict';
import { isRoomMembershipError, roomToOpen, openRoomKey, takeRoomRequest } from '../src/utils/messengerRooms.js';

const rooms = [{ room_id: 'first' }, { room_id: 'second' }];

test('restore a remembered room only when still a member', () => {
  assert.equal(roomToOpen(rooms, { remembered: 'second' }), 'second');
  assert.equal(roomToOpen(rooms, { remembered: 'deleted' }), '');
  assert.equal(roomToOpen([], { remembered: 'second' }), '');
  assert.equal(roomToOpen(rooms, {}), '');
});

test('a valid notification takes precedence, an expired one never opens an unrelated room', () => {
  assert.equal(roomToOpen(rooms, { requested: 'second', current: 'first' }), 'second');
  assert.equal(roomToOpen(rooms, { requested: 'left', remembered: 'first' }), '');
  assert.equal(roomToOpen(rooms, { requested: 'left', current: 'first' }), 'first');
});

test('refresh keeps an active room only while membership exists', () => {
  assert.equal(roomToOpen(rooms, { current: 'second' }), 'second');
  assert.equal(roomToOpen(rooms.slice(0, 1), { current: 'second' }), '');
});

test('notification is consumed once, scoped to the account, and tolerates invalid storage', () => {
  const data = new Map([
    [openRoomKey('a'), JSON.stringify({ roomId: 'second' })],
    [openRoomKey('b'), 'broken'],
  ]);
  const previous = globalThis.window;
  try {
    globalThis.window = { localStorage: { getItem: key => data.get(key), removeItem: key => data.delete(key) } };
    assert.equal(takeRoomRequest('a'), 'second');
    assert.equal(takeRoomRequest('a'), '');
    assert.equal(data.size, 1);
    assert.equal(takeRoomRequest('b'), '');
    assert.equal(data.size, 0);
    globalThis.window = {};
    assert.equal(takeRoomRequest('a'), '');
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test('only the specific membership rejection invalidates the current room', () => {
  const message = '참여 중인 대화방의 공지사항만 확인할 수 있습니다.';
  assert.equal(isRoomMembershipError({ code: 'P0001', message }), true);
  assert.equal(isRoomMembershipError({ code: 'P0001', message: 'invalid input' }), false);
  assert.equal(isRoomMembershipError({ code: '57014', message: 'timeout' }), false);
  assert.equal(isRoomMembershipError({ code: 'P0001' }), false);
  assert.equal(isRoomMembershipError(null), false);
});
