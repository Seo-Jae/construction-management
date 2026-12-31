// The bot token lives only in Supabase Edge Function secrets.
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

export function privateRecipient(updates, challenge) {
  if (!uuid.test(challenge) || !Array.isArray(updates)) return null;
  const ids = new Set();
  for (const { message: m } of updates) {
    if (m?.chat?.type === 'private' && Number.isSafeInteger(m.chat.id) && m.chat.id > 0 &&
      m.from?.id === m.chat.id && m.from.is_bot === false && !m.forward_origin && !m.via_bot &&
      m.text === '/start ' + challenge) ids.add(m.chat.id);
  }
  return ids.size === 1 ? [...ids][0] : null;
}

export function notification(items) {
  const rows = items.map(({ kind, detail, n, since }) => {
    const time = new Date(new Date(since).getTime() + 9 * 3600000).toISOString().slice(5,16).replace('T',' ');
    const label = Object.hasOwn(labels, kind) ? labels[kind] : '알림';
    const info = Object.hasOwn(details, detail) ? ' · ' + details[detail] : '';
    return time + '  ' + label + info + '  ' + Number(n) + '건';
  });
  return ['[욱림건설 ERP]', ...rows, '', '한국 시간 기준 · 상세 내용은 ERP에서 확인해 주세요.'].join('\n');
}

export function makeHandler(env, request = fetch) {
  const base = env('SUPABASE_URL');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  const token = (env('ERP_TELEGRAM_BOT_TOKEN') || '').trim();
  const bot = /^[0-9]{5,16}:[a-zA-Z0-9_-]{30,90}$/.test(token) ? Number(token.split(':')[0]) : null;
  async function rpc(name, args, authorization) {
    const res = await request(base + '/rest/v1/rpc/erp_mobile_' + name, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4500),
      headers: { apikey: authorization ? env('SUPABASE_ANON_KEY') : service,
        Authorization: authorization || 'Bearer ' + service, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw Error('rpc');
    return res.json();
  }
  const worker = (action, params) => rpc('worker', { p_action: action, p_params: params });
  async function telegram(method, body) {
    if (!bot) return { status: 'token' };
    try {
      const response = await request('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST', signal: AbortSignal.timeout(6500), redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (response.ok && data.ok) return { status: 'ok', result: data.result };
      const status = ({ 401: 'token', 404: 'token', 403: 'blocked', 400: 'blocked',
        409: 'webhook', 429: 'busy' })[response.status] || 'network';
      return { status, delay: Number(data.parameters?.retry_after) || 60 };
    } catch {
      // Never log error messages or request URLs (they can contain a token).
      return { status: 'network' };
    }
  }
  async function send(target, text) {
    if (!bot) return { status: 'token' };
    if (target.bot !== bot) return { status: 'changed' };
    if (!Number.isSafeInteger(target.chat) || target.chat <= 0) return { status: 'blocked' };
    const { status, delay } = await telegram('sendMessage', {
      chat_id: target.chat, text, protect_content: true,
    });
    return { status: status === 'ok' ? 'sent' : status, delay: delay || 60 };
  }
  return async req => {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'POST') return reply('invalid', {}, 405);
    try {
      const { action, ticket } = await req.json();
      if (action === 'deliver') {
        if (typeof ticket !== 'string' || !uuid.test(ticket)) return reply('denied', {}, 403);
        const batch = await worker('claim', { ticket });
        if (!batch) return reply('denied', {}, 403);
        const result = await send(batch, notification(batch.items));
        await worker('finish', { ticket, ...result });
        return reply('ok');
      }
      const jwt = req.headers.get('authorization');
      if (!jwt?.startsWith('Bearer ') || !['begin','pair','test'].includes(action)) return reply('denied', {}, 403);
      const config = await rpc('settings', { p_action: 'read' }, jwt);
      if (!config?.owner) return reply('denied', {}, 403);
      const { owner, challenge, connected } = config;
      if (action === 'test') {
        const target = await worker('test', { owner });
        if (!target) return reply('unlinked');
        const result = await send(target, '[욱림건설 ERP] 테스트 알림입니다. 개인 대화 연결을 확인했습니다.');
        return reply(result.status);
      }
      if (connected) return reply('linked');
      if (action === 'begin') {
        const { status, result } = await telegram('getMe', {});
        if (status !== 'ok') return reply(status);
        if (result?.id !== bot || !/^[a-zA-Z0-9_]{5,32}$/.test(result.username)) return reply('token');
        const settings = await rpc('settings', { p_action: 'begin' }, jwt);
        return reply('ready', { username: result.username, challenge: settings.challenge, expires: settings.expires });
      }
      if (!challenge) return reply('expired');
      const { status, result } = await telegram('getUpdates', {
        offset: -50, limit: 50, timeout: 0, allowed_updates: ['message'],
      });
      if (status !== 'ok') return reply(status);
      const chat = privateRecipient(result, challenge);
      if (!chat) return reply('waiting');
      const paired = await worker('pair', { owner, challenge, bot, chat });
      return reply(paired?.ok ? 'linked' : 'expired');
    } catch {
      return reply('network');
    }
  };
}
