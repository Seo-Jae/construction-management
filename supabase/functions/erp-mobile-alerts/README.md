# 욱림건설 ERP 웹 푸시

## 수신 기기 연결

1. 지정 계정으로 PC의 **최고관리자 설정 → 모바일 알림**에서 QR을 스캔하거나, 본인 갤럭시의 Chrome 일반 탭에서 [모바일 알림](https://wooklim-construction-management.vercel.app/?view=mobile-alerts)을 엽니다. 링크에 사용자 정보가 포함되지 않습니다.
2. 해당 계정으로 로그인하고 **이 휴대폰 연결 및 테스트**를 누른 뒤 알림을 허용합니다. 휴대폰 알림창의 테스트 메시지까지 확인합니다. 발송 성공은 푸시 서버가 요청을 접수했다는 뜻입니다.
3. 알림 항목을 선택하고 **설정 저장**을 누릅니다. 로그아웃 후에도 연결은 유지됩니다. 휴대폰 변경·분실 시 PC에서 **연결 해제 → 해제 확인**을 누릅니다. 아직 처리하지 않은 알림은 삭제됩니다.
4. Chrome에서 해당 사이트의 알림이 허용되어 있고 Android 설정에서 Chrome 알림이 켜져 있는지 확인합니다. 시크릿 탭은 지원하지 않습니다. 기기 등록이 만료되면 다시 연결합니다.

## 발송 및 권한

- 기존 계정 UUID, 인증된 이메일, 활성 최고관리자 여부를 DB에서 검증합니다. 관리자 설정은 본인만 조회·저장할 수 있습니다. 새 계정이나 새 가입 신청으로 수신 권한을 부여하지 않습니다. 서비스 역할 이외에는 발송 및 등록 RPC를 호출할 수 없습니다.
- 브라우저 요청은 호출자 JWT로 PostgREST에서 계정을 확인합니다. 예약 발송은 55초 유효한 일회용 작업 식별자를 검증합니다. 두 경로가 같은 함수에 들어오므로 게이트웨이 JWT 검증은 끄고 함수 내에서 각각 인증합니다. 등록 시 Chrome 푸시 주소와 구독 키 형식을 제한하고 리디렉션을 차단합니다. 발송 대상은 DB에 등록된 한 곳으로 고정합니다.
- 브라우저 구독은 별도 서비스 워커 범위 `/erp-mobile/`를 사용합니다. 푸시에는 유형·건수·시각과 허용된 화면 구분만 사용합니다. 요청 URL, 본문, 인증 정보는 기록하지 않습니다.
- 매분 대기 건이 있을 때만 발송합니다. 같은 자동 오류 코드는 5분 단위로 집계합니다. 최대 4회 시도하고 24시간이 지난 건은 폐기합니다. 응답이 끊기면 중복 발송될 수 있습니다. 자동 감지 범위는 로그인한 사용자 화면의 처리되지 않은 예외와 공용 Supabase 클라이언트의 5xx·408 응답, 네트워크 실패입니다. 서버 전체 중단이나 배포 실패를 외부에서 감시하지 않습니다.

## 서버 준비 및 시험

- 마이그레이션 적용 후 단일 설정 행의 계정과 운영 함수 주소를 확인합니다. 함수 배포 후 최초 1회만 아래 관리 쿼리로 발송 키를 초기화합니다. 키는 Edge 런타임에서 생성하고 서명용 비밀키는 Vault에 보관합니다. 별도 봇이나 사용자 API 키가 필요하지 않습니다.

```sql
with setup as (
 update erp_mobile.config set ticket=gen_random_uuid(),ticket_until=now()+interval '120 seconds'
 where owner_id=erp_mobile.owner() and vapid_secret is null and binding is null
 returning ticket,worker_url
) select net.http_post(url:=worker_url,body:=jsonb_build_object('action','initialize','ticket',ticket),timeout_milliseconds:=20000) as setup_request from setup;
```

- 발송 키 초기화 성공 시 `vapid_public`과 `vapid_secret`이 설정되고 티켓이 비워집니다. 개인키와 구독 주소를 로그로 출력하지 않습니다.
- `tests/mobileAlerts.sql`은 수신 계정 지정 후 실제 기기 등록 전에만 실행합니다. 임시 테이블과 시험 값을 사용하고 전체 트랜잭션을 롤백합니다. `node --test tests/mobileAlerts.test.mjs`와 `node tests/feedback/run.mjs`는 실제 푸시를 보내지 않습니다.
