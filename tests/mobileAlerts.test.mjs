import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { makeHandler, notification, subscriptionOf, applicationKeys } from '../supabase/functions/erp-mobile-alerts/handler.mjs';
import { createFaultMonitor } from '../src/utils/mobileFaults.js';
import { matchPhone, subscribePhone, removePhone } from '../src/utils/erpWebPush.js';

const ticket = '00000000-0000-0000-0000-000000000001';
const headers = {Authorization:'Bearer owner'};
const env = key => ({SUPABASE_URL:'https://db.invalid',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'})[key];
const invoke = (fn, payload, auth = headers) => fn(new Request('https://test.invalid', {
  method:'POST', headers:auth, body:JSON.stringify(payload),
}));
const ok = data => Response.json(data);
const subscription = {endpoint:'https://fcm.googleapis.com/fcm/send/example-device1',keys:{auth:'c'.repeat(22),p256dh:'B'+'b'.repeat(86)}};
const keys = await applicationKeys();
const items = [{kind:'bug',detail:'somebody@example.com',since:'2026-12-31T18:12:00Z',n:2,title:'private'}];

test('rejects external, insecure or malformed endpoints and invalid keys', () => {
  assert.equal(keys.publicKey.length,87);
  assert.equal(keys.privateKey.length,43);
  assert.deepEqual(subscriptionOf({...subscription,ignored:1}),subscription);
  for (const endpoint of ['http://fcm.googleapis.com/wp/example-device1','https://example.com/fcm/send/example-device1',
    subscription.endpoint+'?query',subscription.endpoint+'#fragment','https://fcm.googleapis.com@else.invalid/wp/example-device1']) {
    assert.equal(subscriptionOf({...subscription,endpoint}),null);
  }
  assert.equal(subscriptionOf({...subscription,keys:{}}),null);
});

test('only owner can register or request a test, scheduler requires a ticket, Telegram is disabled',async () => {
  let calls = 0;
  const fn = makeHandler(env,assert.fail,async (url,init) => {
    calls++;
    assert.ok(url.endsWith('erp_mobile_settings'));
    assert.equal(init.headers.Authorization,'Bearer owner');
    return ok(null);
  });
  for (const action of ['register','test','pair','begin','deliver']) assert.equal((await invoke(fn,{action})).status,403);
  assert.equal((await invoke(fn,{action:'register'},{})).status,403);
  assert.equal(calls,2);
});

test('registration uses owner and server key and test is sent only to the stored subscription',async () => {
  let sent = 0;
  const fn = makeHandler(env, async (message,sub,vapid) => {
    assert.deepEqual(sub,subscription);
    assert.equal(vapid.privateKey,keys.privateKey);
    assert.match(message.data,/테스트/);
    return {method:'POST',body:'encrypted'};
  }, async (url,init) => {
    if (url.endsWith('erp_mobile_settings')) return ok({owner:'erp-owner',publicKey:keys.publicKey});
    if (url.endsWith('erp_mobile_worker')) {
      assert.equal(init.headers.Authorization,'Bearer service');
      const {p_action:action,p_params:args}=JSON.parse(init.body);
      if (action==='register') {
        assert.deepEqual(args,{owner:'erp-owner',publicKey:keys.publicKey,subscription});
        return ok({ok:true});
      }
      if (action==='tested') return ok({ok:true});
      return ok({subscription,binding:ticket,...keys});
    }
    sent++;
    assert.equal(url,subscription.endpoint);
    assert.equal(init.redirect,'error');
    return new Response('',{status:201});
  });
  assert.deepEqual(await (await invoke(fn,{action:'register',owner:'other',subscription})).json(),{status:'sent'});
  assert.deepEqual(await (await invoke(fn,{action:'test',subscription:{endpoint:'https://example.org'}})).json(),{status:'sent'});
  assert.equal(sent,2);
});

test('scheduled push has no private fields, classifies expiry and backoff and never echoes provider data', async () => {
  assert.match(notification(items).body,/01-01 03:12  오류 제보  2건/);
  assert.doesNotMatch(JSON.stringify(notification(items)),/private|example/);
  assert.equal(notification(items).view,'feedback');
  for (const [code,status] of [[201,'sent'],[410,'expired'],[404,'expired'],[429,'busy'],[503,'network']]) {
    let finish;
    const fn=makeHandler(env,async()=>({method:'POST'}),async(url,init)=>{
      if (url===subscription.endpoint) return new Response('sensitive',{status:code,headers:{'retry-after':'150'}});
      const {p_action,p_params}=JSON.parse(init.body);
      if (p_action==='claim') return ok({subscription,items,binding:ticket,...keys});
      finish=p_params;
      return ok({ok:true});
    });
    assert.deepEqual(await (await invoke(fn,{action:'deliver',ticket},{})).json(),{status:'ok'});
    assert.equal(finish.status,status);
    assert.equal(finish.binding,ticket);
    if (status==='busy') assert.equal(finish.delay,150);
  }
});

test('Galaxy registration requires a gesture and permission, only the dedicated worker handles push',async () => {
  let saved,removed=false;
  const scope='https://erp.invalid/erp-mobile/';
  const registration={scope,active:{state:'activated'},pushManager:{
    getSubscription:async()=>saved,subscribe:async opts=>{
      assert.ok(opts.userVisibleOnly);
      assert.equal(opts.applicationServerKey.length,65);
      saved = {options:opts,toJSON:()=>subscription,unsubscribe:()=>{removed=true;}};
      return saved;
    },
  }};
  const win={location:{origin:'https://erp.invalid'},isSecureContext:true,PushManager:{},
    Notification:{permission:'default',requestPermission:async()=>'denied'},
    navigator:{userAgent:'Android Chrome/123',serviceWorker:{
      register:async(path,opts)=>{assert.equal(path,'/erp-mobile/sw.js');assert.equal(opts.scope,'/erp-mobile/');return registration;},
      getRegistration:async()=>registration,
    }}};
  await assert.rejects(subscribePhone(keys.publicKey,win),/blocked/);
  assert.equal(saved,undefined);
  win.Notification.requestPermission=async()=>'granted';
  assert.deepEqual(await subscribePhone(keys.publicKey,win),subscription);
  assert.ok(await matchPhone(subscription.keys.p256dh,win));
  await removePhone('different',win);
  assert.ok(!removed);
  await removePhone(subscription.keys.p256dh,win);
  assert.ok(removed);
});

test('service worker displays a generic message and opens only same-origin allowlisted views', async () => {
  let shown,destination;
  const actions={};
  const self={location:{origin:'https://erp.invalid'},addEventListener:(k,fn)=>{actions[k]=fn;},
    registration:{showNotification:(title,opts)=>{shown={title,...opts};}},
    clients:{matchAll:async()=>[],openWindow:url=>{destination=url;}}};
  runInNewContext(readFileSync('public/erp-mobile/sw.js','utf8'),{self,URL});
  let task;
  const waitUntil = p=>{task=p;};
  for (const view of ['feedback','user-management','approval-inbox','https://other.invalid']) {
    actions.push({data:{json:()=>({...notification(items),view})},waitUntil});
    assert.match(shown.title,/욱림건설 ERP/);
    actions.notificationclick({notification:{...shown,close:()=>{}},waitUntil});
    await task;
    assert.equal(destination,'https://erp.invalid/?view='+(view.startsWith('https')?'mobile-alerts':view));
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
