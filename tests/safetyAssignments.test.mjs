import test from 'node:test';
import assert from 'node:assert/strict';
import {watchSafetyAssignments} from '../src/utils/safetyAssignments.js';

function setup({fail=false}={}){
  const pending=new Map(),intervals=new Map(),listeners=new Map(),calls=[];
  const clock={
    setTimeout(fn,ms){pending.set(fn,ms);return fn},clearTimeout(fn){pending.delete(fn)},
    setInterval(fn,ms){intervals.set(fn,ms);return fn},clearInterval(fn){intervals.delete(fn)},
    addEventListener(name,fn){listeners.set(name,fn)},
    removeEventListener(name,fn){if(listeners.get(name)===fn)listeners.delete(name)}
  };
  const channel={
    on(type,filter,callback){
      assert.equal(type,'broadcast');
      assert.deepEqual(filter,{event:'refresh'});
      this.notify=callback;
      return this;
    },
    subscribe(callback){this.status=callback}
  };
  const client={
    realtime:{async setAuth(){if(fail)throw Error('Offline')}},
    channel(topic,options){
      assert.equal(topic,'safety-assignments:viewer');
      assert.equal(options.config.private,true);
      return channel;
    },
    async removeChannel(c){assert.equal(c,channel);channel.closed=true}
  };
  const stop=watchSafetyAssignments(client,'viewer',(...args)=>calls.push(args),clock);
  const flush=()=>{for(const fn of Array.from(pending.keys())){pending.delete(fn);fn()}};
  return {channel,calls,stop,flush,pending,intervals,listeners};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('one private invalidation per burst, polling on disconnect and catch-up on reconnect',async()=>{
  const {channel,calls,stop,flush,pending,intervals,listeners}=setup();
  await settle();
  channel.status('SUBSCRIBED');
  assert.equal(intervals.size,0);
  flush();
  assert.deepEqual(calls,[[]]);
  channel.notify({payload:{sites:['ignored']}});
  channel.notify({});
  flush();
  assert.deepEqual(calls,[[],[]]);
  channel.status('TIMED_OUT');
  channel.status('CHANNEL_ERROR');
  assert.deepEqual([...intervals.values()],[10000]);
  for(const fn of intervals.keys())fn();
  flush();
  assert.equal(calls.length,3);
  channel.status('SUBSCRIBED');
  listeners.get('online')();
  flush();
  assert.equal(calls.length,4);
  assert.equal(intervals.size,0);
  channel.notify({});
  stop();
  channel.notify({});
  channel.status('CLOSED');
  assert.ok(channel.closed);
  assert.equal(pending.size+intervals.size+listeners.size,0);
});
test('failed auth retains fallback until unmount and never consumes a public channel',async()=>{
  const {channel,calls,stop,flush,intervals,listeners}=setup({fail:true});
  await settle();
  assert.equal(channel.status,undefined);
  for(const fn of intervals.keys())fn();
  flush();
  assert.deepEqual(calls,[[]]);
  stop();
  assert.equal(intervals.size+listeners.size,0);
});
test('unmount before async authentication cannot leave a listener behind',async()=>{
  const {channel,stop,intervals,listeners}=setup();
  stop();
  await settle();
  assert.equal(channel.status,undefined);
  assert.equal(intervals.size+listeners.size,0);
});
