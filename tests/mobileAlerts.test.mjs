import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler, notification, privateRecipient } from '../supabase/functions/erp-mobile-alerts/handler.mjs';
import { createFaultMonitor } from '../src/utils/mobileFaults.js';

const challenge = '00000000-0000-0000-0000-000000000001';
const dm = { chat:{id:56,type:'private'}, from:{id:56,is_bot:false}, text:'/start ' + challenge };
const auth = { Authorization:'Bearer test' };
const token = '123456:' + 'x'.repeat(35);
const config = { SUPABASE_URL:'https://db.invalid', SUPABASE_ANON_KEY:'anon',
  SUPABASE_SERVICE_ROLE_KEY:'service', ERP_TELEGRAM_BOT_TOKEN:token };
const invoke = (fn, payload, headers = auth) => fn(new Request('https://test.invalid', {
  method:'POST', headers, body:JSON.stringify(payload),
}));
const ok = data => Response.json(data);

test('requires a matching one-to-one command and rejects ambiguous, forwarded and bot messages', () => {
  assert.equal(privateRecipient([{message:dm}],challenge),56);
  for (const change of [{chat:{type:'group',id:56}}, {from:{id:1,is_bot:false}}, {from:{id:56,is_bot:true}},
    {text:'/start'}, {forward_origin:{}}, {via_bot:{}}, {text:dm.text+'1'}]) {
    assert.equal(privateRecipient([{message:{...dm,...change}}],challenge),null);
  }
  const other = { ...dm, chat:{id:57,type:'private'},from:{id:57,is_bot:false} };
  assert.equal(privateRecipient([{message:dm},{message:other}],challenge),null);
});

test('second administrator, missing login or invalid ticket cannot call Telegram', async () => {
  let checks = 0;
  const handler = makeHandler(k => config[k], async (url, init) => {
    checks++;
    assert.ok(url.endsWith('erp_mobile_settings'));
    assert.equal(init.headers.Authorization, auth.Authorization);
    return ok(null);
  });
  assert.equal((await invoke(handler,{action:'test'},{})).status,403);
  assert.equal((await invoke(handler,{action:'deliver',ticket:'fake'})).status,403);
  for (const action of ['begin','pair','test']) assert.equal((await invoke(handler,{action})).status,403);
  assert.equal(checks,3);
});

test('pairing and test sends use verified identities, never user-supplied destination, owner or text', async () => {
  let linked = false;
  const handler = makeHandler(k => config[k], async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.endsWith('erp_mobile_settings')) return ok({owner:'my-uuid',challenge,connected:linked});
    if (url.endsWith('getUpdates')) return ok({ok:true,result:[{message:dm}]});
    if (url.endsWith('erp_mobile_worker')) {
      assert.equal(init.headers.Authorization,'Bearer service');
      assert.equal(body.p_params.owner,'my-uuid');
      if (body.p_action==='pair') {
        assert.deepEqual(body.p_params,{owner:'my-uuid',challenge,chat:56,bot:123456});
        linked = true;
        return ok({ok:true});
      }
      return ok({chat:56,bot:123456});
    }
    assert.ok(url.endsWith('/sendMessage'));
    assert.equal(body.chat_id,56);
    assert.equal(body.protect_content,true);
    assert.ok(!body.text.includes('external'));
    return ok({ok:true});
  });
  for (const [action,status] of [['pair','linked'],['test','sent']]) {
    const res = await invoke(handler,{action,chat:99,owner:'external',text:'external'});
    assert.deepEqual(await res.json(),{status});
  }
});

test('batch text is allowlisted and rate limit triggers safe retry status', async () => {
  const items = [{ kind:'bug',detail:'somebody@example.com',since:'2026-12-31T18:12:00Z',n:2,title:'private' }];
  assert.match(notification(items), /01-01 03:12  오류 제보  2건/);
  assert.doesNotMatch(notification(items), /private|example/);
  let finish;
  const handler = makeHandler(k => config[k], async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.endsWith('sendMessage')) return Response.json({parameters:{retry_after:124}},{status:429});
    if (body.p_action==='claim') return ok({items,chat:56,bot:123456});
    finish = body.p_params;
    return ok({ok:true});
  });
  assert.equal((await invoke(handler,{action:'deliver',ticket:challenge},{})).status,200);
  assert.deepEqual(finish,{ticket:challenge,status:'busy',delay:124});
});

test('missing secret or changed bot never sends, exceptions do not disclose credentials', async () => {
  for (const [secret,status] of [['','token'],[token,'changed'],[token,'network']]) {
    let calls = 0;
    const fn = makeHandler(k => k==='ERP_TELEGRAM_BOT_TOKEN' ? secret : config[k],async url => {
      if (url.endsWith('erp_mobile_settings')) return ok({owner:'owner'});
      if (url.endsWith('erp_mobile_worker')) return ok({chat:56,bot:status==='changed'?123455:123456});
      calls++;
      throw Error(url);
    });
    const result = await invoke(fn,{action:'test'});
    assert.deepEqual(await result.json(),{status});
    assert.equal(calls,status==='network'?1:0);
  }
});

test('monitor preserves original data and failures, coalesces errors, ignores auth, abort and self-notification', async () => {
  const sent = [];
  const monitor = createFaultMonitor(code => { sent.push(code); });
  const win = new EventTarget();
  const stop = monitor.listen(win);
  win.dispatchEvent(Object.assign(new Event('error'),{error:new TypeError('secret')}));
  win.dispatchEvent(new Event('unhandledrejection'));
  const base = 'https://example.invalid/rest/v1/';
  const response = new Response('sensitive',{status:500});
  const fetch = monitor.observe(() => response);
  assert.equal(await fetch(base+'users?name=secret'),response);
  await fetch(base+'users');
  await fetch(base+'users',{method:'POST'});
  await fetch(base+'rpc/erp_mobile_fault',{method:'PUT'});
  await fetch('https://example.invalid/auth/v1/token');
  await monitor.observe(() => ({status:403}))(base+'roles');
  const abort = new DOMException('cancel','AbortError');
  await assert.rejects(monitor.observe(() => Promise.reject(abort))(base+'a'),e=>e===abort);
  stop();
  win.dispatchEvent(new Event('error'));
  await new Promise(r=>setTimeout(r,1));
  assert.equal(await response.text(),'sensitive');
  assert.deepEqual(sent,['type','promise','read','write']);
});
