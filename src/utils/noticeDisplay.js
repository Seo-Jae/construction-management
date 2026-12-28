export const NOTICE_TARGETS = {
  dashboard: 'Dashboard만',
  login: '로그인 화면만',
  both: '두 화면 모두',
};

export function noticeTargetsFor(screen) {
  if (screen !== 'dashboard' && screen !== 'login') throw new Error('잘못된 공지 표시 위치입니다.');
  return [screen, 'both'];
}
