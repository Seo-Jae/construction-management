import test from 'node:test';
import assert from 'node:assert/strict';
import {bindWorkbookMiddlePan} from '../src/utils/laborWorkbookPan.js';

test('middle-button dragging pans both axes and stops when released',()=>{
  const root=new EventTarget(),win=new EventTarget(),classes=new Set();
  const surface={scrollLeft:20,scrollTop:50,classList:{add:value=>classes.add(value),remove:value=>classes.delete(value)}};
  root.contains=node=>node===surface;
  const send=(receiver,type,properties)=>{
    const event=new Event(type,{cancelable:true});
    Object.defineProperties(event,Object.fromEntries(Object.entries(properties).map(([key,value])=>[key,{value}])));
    receiver.dispatchEvent(event);
    return event;
  };
  const unbind=bindWorkbookMiddlePan(root,win);
  const onSurface={pointerId:1,target:{closest:()=>surface},clientX:100,clientY:100};
  assert.equal(send(root,'pointerdown',{...onSurface,button:0}).defaultPrevented,false);
  assert.equal(send(root,'pointerdown',{...onSurface,button:1}).defaultPrevented,true);
  send(win,'pointermove',{pointerId:1,buttons:4,clientX:145,clientY:125});
  assert.deepEqual([surface.scrollLeft,surface.scrollTop],[65,75]);
  send(win,'pointermove',{pointerId:1,buttons:4,clientX:135,clientY:115});
  assert.deepEqual([surface.scrollLeft,surface.scrollTop],[55,65]);
  send(win,'pointerup',{pointerId:1});
  send(win,'pointermove',{pointerId:1,buttons:0,clientX:180,clientY:100});
  assert.deepEqual([surface.scrollLeft,surface.scrollTop],[55,65]);
  assert.equal(classes.size,0);
  unbind();
});
