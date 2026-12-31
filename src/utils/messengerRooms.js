// A stored room or a notification is a request, not proof of membership.
// Only call this after a successful messenger_list_rooms response.
export function roomToOpen(rooms, { current = '', requested = '', remembered = '' }) {
  const member = id => Boolean(id) && rooms.some(room => room.room_id === id);
  if (member(requested)) return requested;
  if (member(current)) return current;
  // Never mark a different room read when the user clicked an expired notification.
  return !requested && member(remembered) ? remembered : '';
}

export const openRoomKey = userId => 'wooklim-messenger-open-room:' + userId;

export function takeRoomRequest(userId) {
  const key = openRoomKey(userId);
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return '';
    window.localStorage.removeItem(key);
    return String(JSON.parse(raw)?.roomId || '');
  } catch {
    return '';
  }
}

export function isRoomMembershipError(error) {
  return error?.code === 'P0001' && Boolean(error.message?.includes('참여 중인 대화방의 공지사항만'));
}
