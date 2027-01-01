// Browser calls are authorized by PostgREST against auth.uid(). Cron calls
// instead consume a short-lived, single-use ticket for a server-chosen batch.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Cache-Control': 'no-store',
};
const labels = {
  signup: '회원가입 신청', site: '신규 현장 개설 신청', bug: '오류 제보',
  improvement: '기능 개선 건의', question: '사용 문의', other: '기타 제보',
  approval: '내 결재 차례', decision: '내 문서 결재 결과',
  runtime: '화면 오류 감지', backend: '통신·서버 오류 감지',
};
const details = {
  runtime: '실행 오류', type: 'TypeError', reference: 'ReferenceError', promise: '비동기 처리',
  chunk: '화면 파일 로딩', read: '조회 실패', write: '등록·변경 실패',
  timeout: '응답 시간 초과', network: '연결 실패', approved: '최종 승인', rejected: '반려',
};
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const reply = (status, data = {}, code = 200) =>
  Response.json({ status, ...data }, { status: code, headers: cors });

const endpointPattern = /^https:\/\/fcm[.]googleapis[.]com\/(fcm\/send|wp)\/[A-Za-z0-9_:=.-]{12,}$/;
const subject = 'https://wooklim-construction-management.vercel.app';
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');

export async function applicationKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve:'P-256' }, true, ['sign', 'verify']);
  return {
    publicKey: encode(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
  };
}

// Pin the transport to the Galaxy Chrome push service. Never follow a
// caller-provided host or redirect, and never accept a recipient on send.
export function subscriptionOf(value) {
  const endpoint = value?.endpoint;
  const { p256dh, auth } = value?.keys || {};
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !endpointPattern.test(endpoint) ||
      typeof p256dh !== 'string' || !/^B[A-Za-z0-9_-]{86}$/.test(p256dh) ||
      typeof auth !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return null;
  return { endpoint, keys:{p256dh,auth} };
}

export function notification(items) {
  if (!items) return {title:'욱림건설 ERP · 테스트', body:'휴대폰 알림이 연결되었습니다.', view:'mobile-alerts'};
  const views = new Set(items.map(({ kind }) => {
    if (['site','signup'].includes(kind)) return 'user-management';
    if (['bug','improvement','question','other'].includes(kind)) return 'feedback';
    if (['approval','decision'].includes(kind)) return 'approval-inbox';
    return 'mobile-alerts';
  }));
  const rows = items.map(({ kind, detail, n, since }) => {
    const time = new Date(new Date(since).getTime() + 9 * 3600000).toISOString().slice(5,16).replace('T',' ');
    const label = Object.hasOwn(labels, kind) ? labels[kind] : '알림';
    const info = Object.hasOwn(details, detail) ? ' · ' + details[detail] : '';
    return time + '  ' + label + info + '  ' + Number(n) + '건';
  });
  return {
    title: '욱림건설 ERP · 새 알림 ' + items.reduce((sum,item) => sum + Number(item.n), 0) + '건',
    body: rows.join('\n'), view: views.size === 1 ? [...views][0] : 'mobile-alerts',
  };
}

export function makeHandler(env, buildPushPayload, request = fetch) {
  const base = env('SUPABASE_URL');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  async function rpc(name, args, authorization) {
    const res = await request(base + '/rest/v1/rpc/erp_mobile_' + name, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4500),
      headers: { apikey: authorization ? env('SUPABASE_ANON_KEY') : service,
        Authorization: authorization || 'Bearer ' + service, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) {
      // Diagnostic codes only. Never log endpoints, keys or error messages.
      if (name === 'worker') {
        const {code} = await res.json().catch(() => ({}));
        console.error('ERP push worker',args.p_action,res.status,/^[A-Z0-9]{5,12}$/.test(code) ? code : 'unknown');
      }
      throw Error('rpc');
    }
    return res.json();
  }
  const worker = (action, params) => rpc('worker', { p_action: action, p_params: params });
  async function send(target) {
    const subscription = subscriptionOf(target.subscription);
    if (!subscription) return {status:'expired'};
    try {
      const message = {data:JSON.stringify(notification(target.items)), options:{ttl:300}};
      const payload = await buildPushPayload(message,subscription,{
        subject, publicKey:target.publicKey, privateKey:target.privateKey,
      });
      const res = await request(subscription.endpoint, {
        ...payload, signal:AbortSignal.timeout(7000), redirect:'error',
      });
      if (res.ok) return {status:'sent'};
      if ([404,410].includes(res.status)) return {status:'expired'};
      if (res.status===429) return {status:'busy',delay:Math.ceil(Number(res.headers.get('retry-after')) || 60)};
      if ([401,403].includes(res.status)) return {status:'blocked'};
      return {status:'network'};
    } catch {
      // Provider errors can contain a subscription endpoint. Don't log them.
      return {status:'network'};
    }
  }
  return async req => {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return reply('invalid', {}, 405);
    try {
      const {action, ticket, subscription} = await req.json();
      if (action === 'deliver' || action === 'initialize') {
        if (typeof ticket !== 'string' || !uuid.test(ticket)) return reply('denied',{},403);
        if (action === 'initialize') {
          const allowed = await worker('setup_check',{ticket});
          if (!allowed?.ok) return reply('denied',{},403);
          const keys = await applicationKeys();
          // Verify the encoder at startup on this runtime without network delivery.
          const probe = await applicationKeys();
          await buildPushPayload({data:'ready',options:{ttl:60}}, {
            endpoint:'https://fcm.googleapis.com/fcm/send/setup-validation',
            keys:{p256dh:probe.publicKey,auth:encode(crypto.getRandomValues(new Uint8Array(16)))},
          }, {subject,...keys});
          const result = await worker('initialize',{ticket,...keys});
          return result?.ok ? reply('ready') : reply('denied',{},403);
        }
        const batch = await worker('claim',{ticket});
        if (!batch) return reply('denied',{},403);
        const result = await send(batch);
        await worker('finish',{ticket,binding:batch.binding,...result});
        return reply('ok');
      }
      const jwt = req.headers.get('authorization');
      if (!jwt?.startsWith('Bearer ') || !['register','test'].includes(action)) return reply('denied', {}, 403);
      const config = await rpc('settings', {p_action:'read'}, jwt);
      if (!config?.owner) return reply('denied', {}, 403);
      const {owner, publicKey} = config;
      if (!publicKey) return reply('unavailable');
      if (action === 'register') {
        const sub = subscriptionOf(subscription);
        if (!sub) return reply('unsupported');
        const saved = await worker('register',{owner,publicKey,subscription:sub});
        if (!saved?.ok) return reply('occupied');
      }
      const target = await worker('test',{owner});
      if (!target) return reply('unlinked');
      const result = await send(target);
      await worker('tested',{binding:target.binding,...result});
      return reply(result.status);
    } catch {
      return reply('network');
    }
  };
}
