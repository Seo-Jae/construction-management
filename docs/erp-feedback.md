# ERP 알림 적용 기준

저장·등록·삭제 성공은 화면을 밀지 않고 상단 중앙에 한 번 표시한다. 기본 안내와 성공은 3.2초, 경고와 단순 오류는 5.5초로 설정한다. 입력칸에 초점을 유지하고 안내 위로 포인터가 오면 닫힘을 멈춘다.

- 일반 메뉴는 `useDashboardToast()`의 반환 함수에 문구와 심각도를 넘긴다. 같은 결과를 본문에도 출력하지 않는다.
- 별도 창이거나 상태로 관리하는 안내는 `<DashboardToast message={...} severity="success" onClose={...} />`를 해당 창 안에서 렌더링한다. 닫기 시 해당 안내 상태만 비운다.
- 필수 입력, 합계 차이, 재시도, 업로드 검증 결과, 미저장 상태는 조치할 수 있는 위치에 계속 남긴다. 공종 선택 반영 결과와 노임 시트의 작업 버튼이 있는 안내도 자동으로 닫지 않는다.
- 취소할 수 있는 작업은 `if (!await confirmAction(message)) return;`을 먼저 실행한다. 별도 창에서는 `confirmIn(ownerWindow, message)`를 쓴다. 사유가 필요하면 `requestReason(message, initial, minLength)`을 기다린 뒤 취소 여부를 확인한다. 호출부가 반환값을 검사할 때도 반드시 기다린다.
- Windows의 파일 저장 위치 선택, 시스템 권한, 종료·재시작과 브라우저의 미저장 이탈 보호는 그대로 둔다.

## 회귀 확인

`node --test tests/erpFeedback.test.mjs tests/dashboardScheduleHistory.test.mjs`로 공통 경로와 취소 처리를 확인한다.

Windows에서 루트와 desktop 의존성을 설치한 뒤 `node tests/feedback/run.mjs`로 조직도 삭제·취소, 입력 오류, 보조창, 중복 방지 및 자동 닫기를 90%와 100%로 확인한다. 실제 조직도 컴포넌트를 사용하며 메모리 데이터만 변경한다.
